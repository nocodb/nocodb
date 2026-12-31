import path from 'path';
import axios from 'axios';
import FormData from 'form-data';
import { Logger } from '@nestjs/common';
import { OperationSource } from 'nocodb-sdk';
import type {
  FileTransfer,
  TransferAttachment,
} from '~/helpers/exportImportHelpers';
import { FailedFiles } from '~/helpers/exportImportHelpers';
import NcPluginMgrv2 from '~/helpers/NcPluginMgrv2';
import {
  attachmentRefResolvesToStorage,
  resolveAttachmentFilePath,
} from '~/helpers/attachmentHelpers';
import { getFilteredAgents } from '~/utils/ssrf';

const logger = new Logger('MigrationFileUpload');

const UPLOAD_TIMEOUT_MS = 5 * 60_000;
const RETRY_DELAYS_MS = [1_000, 4_000];
// One file can get a 404 of its own, from a proxy or a storage plugin.
const MISSING_ENDPOINT_AFTER = 3;

/** Sends each file's bytes to the destination, which may not be able to reach this instance. */
export class MigrationFileUploader implements FileTransfer {
  private readonly failed = new FailedFiles();
  private sentAny = false;
  private missing = 0;
  // The destination has no upload endpoint: it is older than this instance.
  private unsupported = false;

  constructor(private readonly uploadUrl: string) {}

  async prepare(attachment: any): Promise<TransferAttachment | null> {
    const { title, mimetype, size } = attachment;
    const ref = attachment.path ?? attachment.url;
    // A link to somewhere else: the destination fetches or keeps it.
    if (!attachmentRefResolvesToStorage(ref)) {
      return { url: attachment.url, title, mimetype, size };
    }
    if (this.unsupported) {
      this.failed.add(title || path.basename(ref));
      return null;
    }

    for (let attempt = 0; ; attempt++) {
      try {
        const sent = await this.send(attachment, ref);
        this.sentAny = true;
        this.unsupported = false;
        return sent;
      } catch (e) {
        const status = e?.response?.status;
        if ((status === 404 || status === 405) && !this.sentAny) {
          this.missing++;
          if (this.missing >= MISSING_ENDPOINT_AFTER) this.unsupported = true;
        }
        // Refused for what it is: asking again won't change that.
        const final = status >= 400 && status < 500 && status !== 429;
        if (final || attempt >= RETRY_DELAYS_MS.length) {
          logger.error(`File upload failed: ${e?.message}`, e?.stack);
          this.failed.add(title || path.basename(ref));
          return null;
        }
        await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]));
      }
    }
  }

  warnings(): string[] {
    const failed = this.failed.warnings();
    if (this.unsupported) {
      return [
        'Files were not copied, because this NocoDB is an older version. Update it and copy the project again.',
        ...failed,
      ];
    }
    // Too few files to be sure.
    if (this.missing && !this.sentAny) {
      return [
        'Files were not copied. This NocoDB may be an older version. Update it and copy the project again.',
        ...failed,
      ];
    }
    return failed;
  }

  private async send(attachment: any, ref: string) {
    const storage = await NcPluginMgrv2.storageAdapter();
    const stream = await storage.fileReadByStream(
      resolveAttachmentFilePath(attachment),
    );
    const { title, mimetype, size } = attachment;
    const form = new FormData();
    form.append('file', stream, {
      filename: title || path.basename(ref),
      contentType: mimetype || 'application/octet-stream',
    });

    try {
      const { data } = await axios.post(this.uploadUrl, form, {
        headers: form.getHeaders(),
        timeout: UPLOAD_TIMEOUT_MS,
        maxBodyLength: Infinity,
        maxRedirects: 0,
        ...getFilteredAgents({
          url: this.uploadUrl,
          source: OperationSource.MIGRATION,
        }),
      });
      if (typeof data?.url !== 'string') throw new Error('Unexpected response');
      return { url: data.url as string, title, mimetype, size };
    } finally {
      stream.destroy();
    }
  }
}
