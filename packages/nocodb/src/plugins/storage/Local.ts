import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { Readable } from 'stream';
import mkdirp from 'mkdirp';
import { globStream } from 'glob';
import { Logger } from '@nestjs/common';
import type {
  FileCreateByUrlOptions,
  IStorageAdapterV2,
  XcFile,
} from '~/types/nc-plugin';
import { validateAndNormaliseLocalPath } from '~/helpers/attachmentHelpers';
import { NcError } from '~/helpers/ncError';
import { fetchSourceFile } from '~/utils/pluginUtils';
import { getToolDir } from '~/utils/nc-config';

// Flush a new file and its directory entries to disk, so an upload survives
// a power cut once it is answered. `madeDir` is the first dir mkdirp made.
async function syncToDisk(filePath: string, madeDir?: string | void) {
  const file = await fs.promises.open(filePath, 'r+');
  try {
    await file.sync();
  } finally {
    await file.close();
  }

  // Windows cannot fsync a directory
  if (process.platform === 'win32') return;

  // Sync the file's dir, and the parent of every dir mkdirp just made
  const lastDir = path.dirname(madeDir || filePath);
  for (let dir = path.dirname(filePath); ; dir = path.dirname(dir)) {
    const handle = await fs.promises.open(dir, 'r');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (dir === lastDir || dir === path.dirname(dir)) break;
  }
}

export default class Local implements IStorageAdapterV2 {
  name = 'Local';
  protected logger = new Logger(Local.name);

  public async fileCreate(key: string, file: XcFile): Promise<any> {
    const destPath = validateAndNormaliseLocalPath(key);
    try {
      const madeDir = await mkdirp(path.dirname(destPath));
      const data = await promisify(fs.readFile)(file.path);
      await promisify(fs.writeFile)(destPath, data);
      await syncToDisk(destPath, madeDir);
      await promisify(fs.unlink)(file.path);
      // await fs.promises.rename(file.path, destPath);
    } catch (e) {
      NcError._.storageFileCreateError(e.message);
    }
  }

  async fileCreateByUrl(
    key: string,
    url: string,
    {
      fetchOptions: { buffer } = { buffer: false },
      source,
    }: FileCreateByUrlOptions = {},
  ): Promise<any> {
    const destPath = validateAndNormaliseLocalPath(key);
    return fetchSourceFile(
      url,
      {
        buffer,
        source,
        headers: {
          accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.9',
          'accept-language': 'en-US,en;q=0.9',
          'cache-control': 'no-cache',
          pragma: 'no-cache',
          'user-agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/107.0.0.0 Safari/537.36',
          origin: 'https://www.airtable.com/',
        },
      },
      async (response) => {
        try {
          if (buffer) {
            const madeDir = await mkdirp(path.dirname(destPath));
            await fs.promises.writeFile(destPath, Buffer.from(response.data));
            await syncToDisk(destPath, madeDir);
            return {
              url: null,
              data: response.data,
            };
          } else {
            await this.fileCreateByStream(key, response.data);
            return {
              url: null,
              data: null,
            };
          }
        } catch (err) {
          NcError._.storageFileCreateError(
            `Failed to create file from URL: ${err.message}`,
          );
        }
      },
    );
  }

  public async fileCreateByStream(
    key: string,
    stream: Readable,
  ): Promise<string | null> {
    const destPath = validateAndNormaliseLocalPath(key);

    try {
      const madeDir = await mkdirp(path.dirname(destPath));

      await new Promise<void>((resolve, reject) => {
        const writableStream = fs.createWriteStream(destPath);

        writableStream.on('finish', () => resolve());
        writableStream.on('error', reject);

        stream.on('error', reject);
        stream.pipe(writableStream);
      });

      await syncToDisk(destPath, madeDir);

      // destPath is already resolved; don't re-key it through fileRead
      await fs.promises.access(destPath, fs.constants.R_OK);

      return null;
    } catch (e) {
      NcError._.storageFileStreamError(e.message);
    }
  }

  public async fileReadByStream(
    key: string,
    options?: { encoding?: string; start?: number; end?: number },
  ): Promise<Readable> {
    try {
      const srcPath = validateAndNormaliseLocalPath(key);

      // Check if file exists before creating stream
      await fs.promises.access(srcPath, fs.constants.R_OK);

      return fs.createReadStream(srcPath, {
        ...(options?.encoding && {
          encoding: options.encoding as BufferEncoding,
        }),
        ...(options?.start !== undefined && { start: options.start }),
        ...(options?.end !== undefined && { end: options.end }),
      });
    } catch (e) {
      NcError._.storageFileStreamError(e.message);
    }
  }

  public async fileSize(key: string): Promise<number> {
    try {
      const { size } = await fs.promises.stat(
        validateAndNormaliseLocalPath(key),
      );
      return size;
    } catch (e) {
      NcError._.storageFileReadError(e.message);
    }
  }

  public async getDirectoryList(key: string): Promise<string[]> {
    try {
      const destDir = validateAndNormaliseLocalPath(key);
      return await fs.promises.readdir(destDir);
    } catch (e) {
      NcError._.storageFileReadError(`Failed to list directory: ${e.message}`);
    }
  }

  async fileDelete(path: string): Promise<any> {
    try {
      return await fs.promises.unlink(validateAndNormaliseLocalPath(path));
    } catch (e) {
      NcError._.storageFileDeleteError(e.message);
    }
  }

  public async fileRead(filePath: string): Promise<any> {
    try {
      const fileData = await fs.promises.readFile(
        validateAndNormaliseLocalPath(filePath, true),
      );
      return fileData;
    } catch (e) {
      NcError._.storageFileReadError(e.message);
    }
  }

  public async scanFiles(globPattern: string) {
    try {
      // Normalize the path separator
      globPattern = globPattern.replace(/\//g, path.sep);

      // remove all dots from the glob pattern
      globPattern = globPattern.replace(/\./g, '');

      // remove the leading slash
      globPattern = globPattern.replace(/^\//, '');

      // Ensure the pattern starts with 'nc/uploads/'
      if (!globPattern.startsWith(path.join('nc', 'uploads'))) {
        globPattern = path.join('nc', 'uploads', globPattern);
      }

      // files live under the tool dir, which differs from cwd in Docker
      const globStreamInstance = globStream(globPattern, {
        nodir: true,
        cwd: getToolDir(),
      });

      const stream = Readable.from(globStreamInstance);

      // Forward errors from glob stream
      globStreamInstance.on('error', (error) => {
        stream.destroy(error as any);
      });

      return stream;
    } catch (e) {
      NcError._.storageFileReadError(`Failed to scan files: ${e.message}`);
    }
  }

  init(): Promise<any> {
    return Promise.resolve(undefined);
  }

  test(): Promise<boolean> {
    return Promise.resolve(false);
  }

  getUploadedPath(filePath: string): { path?: string; url?: string } {
    const usePath = filePath.startsWith('/')
      ? filePath.replace(/^\/+/, '')
      : filePath;

    return {
      path: path.join('download', usePath),
    };
  }
}
