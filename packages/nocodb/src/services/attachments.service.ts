import path from 'path';
import Url from 'url';
import { Readable } from 'stream';
import { AppEvents, OperationSource, PublicAttachmentScope } from 'nocodb-sdk';
import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import mime from 'mime/lite';
import slash from 'slash';
import PQueue from 'p-queue';
import axios from 'axios';
import hash from 'object-hash';
import moment from 'moment';
import { imageSize } from 'image-size';
import { imageSizeFromFile } from 'image-size/fromFile';
import type { AttachmentReqType, FileType, NcContext } from 'nocodb-sdk';
import type { NcRequest } from '~/interface/config';
import {
  attachmentUrlSource,
  getFilteredAgents,
  internalAttachmentUrlBlockedMessage,
  isInternalUrl,
} from '~/utils/ssrf';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { DataTableService } from '~/services/data-table.service';
import NcPluginMgrv2 from '~/helpers/NcPluginMgrv2';
import { mimeIcons } from '~/utils/mimeTypes';
import { Column, FileReference, PresignedUrl } from '~/models';
import { utf8ify } from '~/helpers/stringHelpers';
import {
  BadRequest,
  Forbidden,
  NcBaseError,
  NcBaseErrorv2,
  NcError,
  NotFound,
  UnprocessableEntity,
} from '~/helpers/catchError';
import { IJobsService } from '~/modules/jobs/jobs-service.interface';
import { JobTypes } from '~/interface/Jobs';
import { RootScopes } from '~/utils/globals';
import {
  attachmentFileName,
  attachmentRandomId,
  attachmentStorageRefs,
  isAttachmentField,
  isSignedStorageAttachment,
  normalizeFilename,
  validateAndNormaliseLocalPath,
} from '~/helpers/attachmentHelpers';
import { supportsThumbnails } from '~/utils/attachmentUtils';
import { attachmentUrlDeadline } from '~/utils/pluginUtils';
import { NC_ATTACHMENT_FIELD_SIZE } from '~/constants';
import { UseWorker } from '~/decorators/use-worker.decorator';
import { abuseSignalsActive } from '~/helpers/abuseSignals';
import { reportInternalUrlLiteral } from '~/helpers/ssrfSignals';
import {
  reportXssInSvgContent,
  reportXssInSvgFile,
} from '~/helpers/xssSignals';
import Noco from '~/Noco';

interface AttachmentObject {
  url?: string;
  path?: string;
  title: string;
  mimetype: string;
  size: number;
  icon?: string;
  signedPath?: string;
  signedUrl?: string;
}

function reportUploadUrl(file: AttachmentReqType | undefined): void {
  const url: unknown = file?.url;
  if (typeof url !== 'string') return;
  if (url.startsWith('data:')) {
    const [metadata, content] = url.split(',', 2);
    reportXssInSvgContent(content, {
      mimetype: metadata.slice('data:'.length),
      fileName: file.fileName,
      encoding: 'base64',
    });
  } else if (Noco.host.workersRunJobs) {
    // Otherwise the upload's own check reports it.
    reportInternalUrlLiteral(url);
  }
}

/** Goes above `@UseWorker`: signals need the request, which stays behind in this process. */
function ReportUploadUrls(): MethodDecorator {
  return (_target, _key, descriptor: PropertyDescriptor) => {
    const upload = descriptor.value;
    descriptor.value = function (param: { urls: AttachmentReqType[] }) {
      if (abuseSignalsActive() && Array.isArray(param?.urls))
        param.urls.forEach(reportUploadUrl);
      return upload.call(this, param);
    };
    return descriptor;
  };
}

@Injectable()
export class AttachmentsService {
  protected logger = new Logger(AttachmentsService.name);

  constructor(
    private readonly appHooksService: AppHooksService,
    @Inject(forwardRef(() => 'JobsService'))
    private readonly jobsService: IJobsService,
    @Inject(forwardRef(() => DataTableService))
    private readonly dataTableService: DataTableService,
  ) {}

  async upload(param: {
    files: FileType[];
    req: NcRequest;
    path?: string;
    scope?: PublicAttachmentScope;
  }) {
    // Validate scope if exist
    if (
      param.scope &&
      !Object.values(PublicAttachmentScope).includes(param.scope)
    ) {
      NcError.invalidAttachmentUploadScope();
    }

    // No MIME allow-list by design — active types are served as forced
    // downloads (isPreviewAllowed). Keep the serve-time guards.

    const userId = param.req?.user?.id || 'anonymous';

    param.path = param.scope
      ? `${hash(userId)}`
      : param.path || `${moment().format('YYYY/MM/DD')}/${hash(userId)}`;

    // TODO: add getAjvValidatorMw
    const _filePath = this.sanitizeUrlPath(
      param.path?.toString()?.split('/') || [''],
    );
    const _destPath = path.join(
      'nc',
      param.scope ? param.scope : 'uploads',
      ..._filePath,
    );

    const storageAdapter = await NcPluginMgrv2.storageAdapter();

    // just in case we want to increase concurrency in future
    const queue = new PQueue({ concurrency: 1 });

    const attachments = [];
    const errors = [];

    if (!param.files?.length) {
      NcError.badRequest('No attachment provided!');
    }

    queue.addAll(
      param.files?.map((file) => async () => {
        try {
          const nanoId = attachmentRandomId();

          // For scoped uploads the scope itself must appear in the stored
          // `attachment.path` (otherwise the signed-URL controller falls
          // back to `nc/uploads/...` because `param.split('/')[2]` won't be a
          // known scope, and the file won't be found).
          const filePath = this.sanitizeUrlPath([
            ...(param.scope ? [param.scope] : []),
            ...(param?.path?.toString()?.split('/') || ['']),
            ...(param.scope ? [nanoId] : []),
          ]);

          const destPath = param.scope
            ? path.join(_destPath, `${nanoId}`)
            : _destPath;

          const originalName = utf8ify(file.originalname);

          // Some clients (e.g. server-to-server / batch upload pipelines) send a
          // generic or missing Content-Type, which we would otherwise persist
          // verbatim and also set as the storage object's Content-Type. That makes
          // browsers refuse to play videos (a <video> source is matched strictly by
          // MIME, unlike <img> which sniffs bytes). Fall back to the extension-derived
          // type so previews, thumbnails and the stored mimetype stay correct.
          const genericMimetypes = ['text/plain', 'application/octet-stream'];
          if (!file.mimetype || genericMimetypes.includes(file.mimetype)) {
            const guessedMimetype = mime.getType(
              path.extname(originalName).slice(1),
            );
            if (guessedMimetype) {
              file.mimetype = guessedMimetype;
            }
          }

          const fileName = param.scope
            ? `${normalizeFilename(
                path.parse(originalName).name,
              )}${path.extname(originalName)}`
            : attachmentFileName(
                normalizeFilename(path.parse(originalName).name),
                path.extname(originalName),
              );

          const tempMetadata: {
            width?: number;
            height?: number;
          } = {};

          if (file.mimetype.includes('image')) {
            // Pure-JS header parse — reads only the bytes needed for dimensions.
            // Replaces sharp().metadata(), which decoded the full image via native
            // libvips SIMD on the web tier and could crash the process with SIGILL
            // (uncatchable by this try/catch). Also removes the limitInputPixels:false
            // full-decode DoS vector. Thumbnail generation still runs sharp, but only
            // on the worker tier via a job.
            try {
              const { width, height } = await imageSizeFromFile(file.path);

              if (width && height) {
                tempMetadata.width = width;
                tempMetadata.height = height;
              }
            } catch (e) {
              this.logger.error(`${file.path} is not an image file`);
            }
          }

          // Before the adapter, which may move the temp file.
          await reportXssInSvgFile(file.path, {
            mimetype: file.mimetype,
            fileName: originalName,
          });

          const url = await storageAdapter.fileCreate(
            slash(path.join(destPath, fileName)),
            file,
          );

          await FileReference.insert(
            {
              workspace_id: RootScopes.ROOT,
              base_id: RootScopes.ROOT,
            },
            {
              storage: storageAdapter.name,
              file_url:
                url ?? path.join('download', filePath.join('/'), fileName),
              file_size: file.size,
              fk_user_id: userId,
              deleted: true, // root file references are always deleted as they are not associated with any record
            },
          );

          const attachment: AttachmentObject = {
            ...(url
              ? { url }
              : {
                  path: path.join('download', filePath.join('/'), fileName),
                }),
            title: originalName,
            mimetype: file.mimetype,
            size: file.size,
            icon: mimeIcons[path.extname(originalName).slice(1)] || undefined,
            ...tempMetadata,
          };

          await PresignedUrl.signAttachment({ attachment });

          attachments.push(attachment);
        } catch (e) {
          errors.push(e);
        }
      }),
    );

    await queue.onIdle();

    if (errors.length) {
      errors.forEach((error) => this.logger.error(error));

      const firstError = errors[0].error;

      if (firstError instanceof NcError || firstError instanceof NcBaseError) {
        throw firstError;
      }

      NcError.internalServerError('Failed to upload attachment');
    }

    const generateThumbnail = attachments.filter((attachment) =>
      supportsThumbnails(attachment),
    );

    if (generateThumbnail.length) {
      await this.jobsService.add(JobTypes.ThumbnailGenerator, {
        context: {
          base_id: RootScopes.ROOT,
          workspace_id: RootScopes.ROOT,
        },
        attachments: generateThumbnail,
        scope: param.scope,
      });
    }

    this.appHooksService.emit(AppEvents.ATTACHMENT_UPLOAD, {
      type: 'file',
      req: param.req,
    });

    return attachments;
  }

  @ReportUploadUrls()
  @UseWorker()
  async uploadViaURL(param: {
    urls: AttachmentReqType[];
    req: NcRequest;
    path?: string;
    scope?: PublicAttachmentScope;
    /**
     * Skip the HEAD pre-check (content-type/length + redirect resolution). Use for
     * pre-signed URLs that authorize GET only — e.g. E2B sandbox downloads, where a
     * HEAD returns 401. Mimetype is then inferred from the file extension and the
     * size cap is still enforced by the storage adapter's streamed GET
     * (axios `maxContentLength`). Pass `size`/`mimetype` on each url when known.
     */
    skipHead?: boolean;
    /** At least this long for each download, in ms, for work in the background. */
    timeout?: number;
    /** Whose rules for private addresses apply. Default: the requesting user's. */
    ssrfSource?: OperationSource;
  }) {
    // Validate scope if exist
    if (
      param.scope &&
      !Object.values(PublicAttachmentScope).includes(param.scope)
    ) {
      NcError.invalidAttachmentUploadScope();
    }

    // No MIME allow-list by design — active types are served as forced
    // downloads (isPreviewAllowed). Keep the serve-time guards.

    const userId = param.req?.user?.id || 'anonymous';
    const ssrfSource = param.ssrfSource ?? attachmentUrlSource(param.req);

    param.path = param.scope
      ? `${hash(userId)}`
      : param.path || `${moment().format('YYYY/MM/DD')}/${hash(userId)}`;

    const filePath = this.sanitizeUrlPath(
      param?.path?.toString()?.split('/') || [''],
    );

    const destPath = path.join(
      'nc',
      param.scope ? param.scope : 'uploads',
      ...filePath,
    );

    const storageAdapter = await NcPluginMgrv2.storageAdapter();

    // just in case we want to increase concurrency in future
    const queue = new PQueue({ concurrency: 1 });

    const attachments = [];
    const errors = [];

    if (!param.urls?.length) {
      NcError.badRequest('No attachment provided!');
    }

    queue.addAll(
      param.urls?.map?.((urlMeta) => async () => {
        try {
          const { url, fileName: _fileName } = urlMeta;

          const nanoId = attachmentRandomId();

          const filePath = this.sanitizeUrlPath([
            ...(param.scope ? [param.scope] : []),
            ...(param?.path?.toString()?.split('/') || ['']),
            ...(param.scope ? [nanoId] : []),
          ]);

          const fileDestPath = param.scope
            ? path.join(destPath, `${nanoId}`)
            : destPath;

          let mimeType,
            response,
            size,
            finalUrl = url;

          let base64TempStream: Readable;
          let base64Buffer: Buffer;

          if (!url.startsWith('data:')) {
            if (await isInternalUrl(url, ssrfSource)) {
              NcError.badRequest(
                internalAttachmentUrlBlockedMessage(ssrfSource),
              );
            }

            if (!param.skipHead) {
              try {
                response = await axios.head(url, {
                  maxRedirects: 5,
                  ...getFilteredAgents({ url, source: ssrfSource }),
                  ...attachmentUrlDeadline({ probe: true }),
                });
              } catch (e) {
                // Pre-signed GET URLs answer HEAD with 403/405: the GET below
                // still enforces the size cap. No response at all is final.
                if (!e?.response) {
                  NcError.badRequest(
                    'Could not fetch the file: the URL is unreachable or timed out',
                  );
                }
              }

              if (response) {
                mimeType = response.headers['content-type']?.split(';')[0];
                size = response.headers['content-length'];

                if (size && +size > NC_ATTACHMENT_FIELD_SIZE) {
                  NcError.get().invalidRequestBody(
                    `File is too large. Maximum allowed size is ${(
                      NC_ATTACHMENT_FIELD_SIZE /
                      (1024 * 1024)
                    ).toFixed(2)} MB`,
                  );
                }

                finalUrl = response.request.res.responseUrl;
              }
            } else {
              // No HEAD probe — take the caller-supplied size (if any);
              size = urlMeta.size ? String(urlMeta.size) : undefined;
            }
          } else {
            if (!url.startsWith('data')) {
              NcError.badRequest('Invalid data URL format');
            }

            const [metadata, base64Data] = url.split(',');

            const metadataHelper = metadata.split(':');

            if (metadataHelper.length < 2) {
              NcError.badRequest('Invalid data URL format');
            }

            const mimetypeHelper = metadataHelper[1].split(';');

            mimeType = mimetypeHelper[0];
            size = Buffer.byteLength(base64Data, 'base64');

            if (size > NC_ATTACHMENT_FIELD_SIZE) {
              NcError.get().invalidRequestBody(
                `File is too large. Maximum allowed size is ${(
                  NC_ATTACHMENT_FIELD_SIZE /
                  (1024 * 1024)
                ).toFixed(2)} MB`,
              );
            }

            base64Buffer = Buffer.from(base64Data, 'base64');
            base64TempStream = Readable.from(base64Buffer);
          }

          const parsedUrl = Url.parse(finalUrl, true);
          const decodedPath = decodeURIComponent(parsedUrl.pathname);
          const fileNameWithExt = _fileName || path.basename(decodedPath);

          const fileName = param.scope
            ? `${normalizeFilename(
                path.parse(fileNameWithExt).name,
              )}${path.extname(fileNameWithExt)}`
            : attachmentFileName(
                normalizeFilename(path.parse(fileNameWithExt).name),
                path.extname(fileNameWithExt),
              );

          if (!mimeType) {
            mimeType =
              mime.getType(path.extname(fileNameWithExt).slice(1)) ||
              'application/octet-stream';
          }

          let attachmentUrl, file;

          if (!base64TempStream) {
            // A failed source download comes back as a 400 (HTTP status or
            // size cap); storage failures stay 500.
            const { url: _attachmentUrl, data: _file } =
              await storageAdapter.fileCreateByUrl(
                slash(path.join(fileDestPath, fileName)),
                finalUrl,
                {
                  fetchOptions: {
                    // The sharp requires image to be passed as buffer.);
                    buffer: mimeType.includes('image'),
                    timeout: param.timeout,
                  },
                  source: ssrfSource,
                },
              );

            attachmentUrl = _attachmentUrl;
            file = _file;
            reportXssInSvgContent(file, {
              mimetype: mimeType,
              fileName: fileNameWithExt,
            });
          } else {
            attachmentUrl = await storageAdapter.fileCreateByStream(
              slash(path.join(fileDestPath, fileName)),
              base64TempStream,
            );

            file = base64Buffer;
          }

          const tempMetadata: {
            width?: number;
            height?: number;
          } = {};

          if (mimeType.includes('image')) {
            // Pure-JS header parse (no native libvips on the web tier) — see the
            // multipart path above. `file` is already a Buffer here.
            try {
              const { width, height } = imageSize(file);

              if (width && height) {
                tempMetadata.width = width;
                tempMetadata.height = height;
              }
            } catch (e) {
              this.logger.error(`${file.path} is not an image file`);
            }
          }

          await FileReference.insert(
            {
              workspace_id: RootScopes.ROOT,
              base_id: RootScopes.ROOT,
            },
            {
              storage: storageAdapter.name,
              file_url:
                attachmentUrl ??
                path.join('download', filePath.join('/'), fileName),
              file_size: size ? parseInt(size) : urlMeta.size,
              fk_user_id: userId,
              deleted: true, // root file references are always deleted as they are not associated with any record
            },
          );

          const attachment: AttachmentObject = {
            ...(attachmentUrl
              ? { url: attachmentUrl }
              : {
                  path: path.join('download', filePath.join('/'), fileName),
                }),
            title: fileNameWithExt,
            mimetype: mimeType || urlMeta.mimetype,
            size: size ? parseInt(size) : urlMeta.size,
            icon:
              mimeIcons[path.extname(fileNameWithExt).slice(1)] || undefined,
            ...tempMetadata,
          };

          await PresignedUrl.signAttachment({ attachment });

          attachments.push(attachment);
        } catch (e) {
          errors.push(e);
        }
      }),
    );

    await queue.onIdle();

    if (errors.length) {
      errors.forEach((error) => this.logger.error(error));

      const firstError = errors[0];

      // only client errors reach the caller; storage/agent errors can carry
      // internal addresses or bucket details
      const isClientError =
        firstError instanceof NcBaseErrorv2
          ? firstError.code < 500
          : firstError instanceof BadRequest ||
            firstError instanceof UnprocessableEntity ||
            firstError instanceof NotFound ||
            firstError instanceof Forbidden;

      if (isClientError) {
        throw firstError;
      }

      NcError.internalServerError('Failed to upload attachment');
    }

    const generateThumbnail = attachments.filter((attachment) =>
      supportsThumbnails(attachment),
    );

    if (generateThumbnail.length) {
      await this.jobsService.add(JobTypes.ThumbnailGenerator, {
        context: {
          base_id: RootScopes.ROOT,
          workspace_id: RootScopes.ROOT,
        },
        attachments: generateThumbnail,
        scope: param.scope,
      });
    }

    this.appHooksService.emit(AppEvents.ATTACHMENT_UPLOAD, {
      type: 'url',
      req: param.req,
    });

    return attachments;
  }

  async getFile(param: { path: string }): Promise<{
    path: string;
    type: string;
  }> {
    const type =
      mime.getType(path.extname(param.path).split('/').pop().slice(1)) ||
      'text/plain';

    const filePath = validateAndNormaliseLocalPath(param.path, true);
    return { path: filePath, type };
  }

  async downloadAttachment(
    context: NcContext,
    param: {
      modelId: string;
      columnId: string;
      rowId: string;
      urlOrPath: string;
    },
  ) {
    const column = await Column.get(context, {
      colId: param.columnId,
    });

    // The record is read by title, so a column of another table would return a
    // same-titled field of this one, whose JSON no attachment read vetted.
    if (
      !column ||
      column.fk_model_id !== param.modelId ||
      column.base_id !== context.base_id
    ) {
      NcError.get(context).fieldNotFound(param.columnId);
    }

    const record = await this.dataTableService.dataRead(context, {
      baseId: context.base_id,
      modelId: param.modelId,
      rowId: param.rowId,
      query: {
        fields: column.title,
      },
    });

    if (!record) {
      NcError.recordNotFound(param.rowId);
    }

    return this.getAttachmentFromRecord({
      record,
      column,
      urlOrPath: param.urlOrPath,
    });
  }

  async getAttachmentFromRecord(param: {
    record: any;
    column: Column;
    urlOrPath: string;
  }) {
    const { record, column, urlOrPath } = param;

    if (!(await isAttachmentField(column))) {
      NcError.genericNotFound('Attachment', urlOrPath);
    }

    const attachment = record[column.title];

    if (!attachment) {
      NcError.genericNotFound('Attachment', urlOrPath);
    }

    // The value can be a plain attachment array (direct Attachment column) or a
    // nested structure when the column is a Lookup/Rollup over an attachment
    // field — e.g. `[[{...}], [{...}]]` for HM/MM links, or deeper for nested
    // lookups. Flatten recursively and collect the attachment objects so the
    // file can be located regardless of nesting. (See lookup attachment
    // download — the value reaching here is the parent row's lookup column.)
    const attachmentObjects: any[] = [];
    const collectAttachments = (val: any) => {
      if (Array.isArray(val)) {
        for (const item of val) collectAttachments(item);
      } else if (val && typeof val === 'object') {
        attachmentObjects.push(val);
      }
    };
    collectAttachments(attachment);

    const fileObject = attachmentObjects.find(
      (a) => a.url === urlOrPath || a.path === urlOrPath,
    );

    if (
      !fileObject ||
      (attachmentStorageRefs(fileObject).length &&
        !isSignedStorageAttachment(fileObject))
    ) {
      NcError.genericNotFound('Attachment', urlOrPath);
    }

    await PresignedUrl.signAttachment({
      attachment: fileObject,
      preview: false,
      filename: fileObject.title,
      expireSeconds: 5 * 60,
    });

    return {
      ...(fileObject?.path
        ? { path: fileObject.signedPath }
        : {
            url: fileObject.signedUrl,
          }),
    };
  }

  sanitizeUrlPath(paths) {
    return paths.map((url) => url.replace(/[/.?#]+/g, '_'));
  }
}
