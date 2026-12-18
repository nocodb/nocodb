import type { Readable } from 'stream';
import type { AttachmentReqType, FileImportType } from 'nocodb-sdk';
import type { NcContext } from '~/interface/config';
import type IStorageAdapterV2 from '~/types/nc-plugin/lib/IStorageAdapterV2';
import {
  isStorageAttachmentRef,
  resolveAttachmentFilePath,
} from '~/helpers/attachmentHelpers';
import { NcError } from '~/helpers/catchError';
import NcPluginMgrv2 from '~/helpers/NcPluginMgrv2';
import { FileReference } from '~/models';

export interface ImportAttachmentOwner {
  context: NcContext;
  userId?: string;
}

const DOT_SEGMENT_RE = /(?:^|[/\\])\.{1,2}(?:[/\\]|$)/;

// `.`/`..` segments in the ref or any decoding of it a storage adapter may apply.
export function hasDotSegment(ref: string): boolean {
  let value = ref;
  for (let i = 0; i < 4; i++) {
    if (DOT_SEGMENT_RE.test(value)) return true;
    const separators = value
      .replace(/%2e/gi, '.')
      .replace(/%2f/gi, '/')
      .replace(/%5c/gi, '\\');
    let decoded = separators;
    try {
      decoded = decodeURIComponent(separators);
    } catch {
      // a lone `%` is a valid file name character
    }
    if (decoded === value) return false;
    value = decoded;
  }
  return true;
}

// A `path` is joined under `nc/uploads`, so it must be a plain relative key.
const isPlainImportPath = (ref: string) =>
  !/^[a-z][a-z0-9+.-]*:/i.test(ref) &&
  !/^[/\\]/.test(ref) &&
  !hasDotSegment(ref);

/**
 * Imports take `path`/`url` from the request body, and the caller's role is
 * resolved against the URL's base, not against whatever the path points at.
 * Checks the one ref the read uses (`path`, else `url`) against the caller's
 * file references and returns the storage key it resolves to.
 */
export async function resolveOwnedImportKey(
  attachment: Pick<AttachmentReqType, 'path' | 'url'>,
  owner: ImportAttachmentOwner,
): Promise<string> {
  const refuse = () =>
    NcError.get(owner.context).unprocessableEntity(
      'Invalid attachment reference',
    );

  const ref = attachment?.path || attachment?.url;
  if (typeof ref !== 'string' || !ref) refuse();

  if (attachment.path) {
    if (!isPlainImportPath(ref)) refuse();
  } else if (hasDotSegment(ref) || !(await isStorageAttachmentRef(ref))) {
    // a url is read as a storage key, so a foreign url is refused
    refuse();
  }

  const accessible = await FileReference.isFileUrlAccessibleForWrite(
    owner.context,
    { fileUrl: ref, userId: owner.userId },
  );
  if (!accessible) refuse();

  const key = resolveAttachmentFilePath({ path: attachment.path, url: ref });
  if (hasDotSegment(key)) refuse();
  return key;
}

export async function assertImportAttachmentOwned(
  attachment: Pick<AttachmentReqType, 'path' | 'url'>,
  owner: ImportAttachmentOwner,
) {
  await resolveOwnedImportKey(attachment, owner);
}

/**
 * Opens a read stream for an uploaded import file.
 *
 * XLSX is a binary ZIP — forcing an encoding would make `fs.createReadStream`
 * emit strings, breaking unzipper. Only text formats get an encoding.
 */
export async function openImportAttachmentStream(
  importType: FileImportType,
  attachment: Pick<AttachmentReqType, 'path' | 'url'>,
  owner: ImportAttachmentOwner,
  encoding?: string,
): Promise<Readable> {
  if (!attachment?.path && !attachment?.url) {
    NcError.badRequest('Attachment path or url is required');
  }

  const filePath = await resolveOwnedImportKey(attachment, owner);

  const storage = (await NcPluginMgrv2.storageAdapter()) as IStorageAdapterV2;

  return storage.fileReadByStream(
    filePath,
    importType === 'excel' ? {} : { encoding: encoding || 'utf-8' },
  );
}

/** Best-effort temp-file cleanup for an uploaded import. */
export async function deleteImportAttachment(
  attachment: Pick<AttachmentReqType, 'path' | 'url'>,
  owner: ImportAttachmentOwner,
): Promise<void> {
  if (!attachment?.path && !attachment?.url) return;

  const key = await resolveOwnedImportKey(attachment, owner);

  const storage = (await NcPluginMgrv2.storageAdapter()) as IStorageAdapterV2;
  await storage.fileDelete(key);
}
