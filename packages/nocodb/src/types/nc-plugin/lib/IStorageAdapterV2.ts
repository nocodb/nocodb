import type { Readable } from 'stream';
import type { OperationSource } from 'nocodb-sdk';

import type IStorageAdapter from './IStorageAdapter';

/*
  #ref: https://github.com/nocodb/nocodb/pull/5608
    fileCreateByStream: write file from a readable stream to the storage
    fileReadByStream: read file from the storage to a readable stream
    getDirectoryList: get files available in a directory

    These methods are added to support export/import without buffering all the data in memory.
    The methods are only available for Local storage adapter for now, and will be implemented for other adapters later.
    The methods are not used in current codebase, but will be used in future.
*/

export interface FileCreateByUrlOptions {
  fetchOptions?: {
    buffer?: boolean;
    // At least this long for the whole download, in ms.
    timeout?: number;
  };
  // SSRF source for the download; defaults to PLUGINS.
  source?: OperationSource;
}

export default interface IStorageAdapterV2<
  TFileCreateByUrlOptions extends FileCreateByUrlOptions = FileCreateByUrlOptions,
> extends IStorageAdapter {
  name: string;
  fileCreateByUrl(
    destPath: string,
    url: string,
    options?: TFileCreateByUrlOptions,
  ): Promise<any>;
  fileCreateByStream(
    destPath: string,
    readStream: Readable,
  ): Promise<string | null>;
  fileReadByStream(
    key: string,
    options?: { encoding?: string; start?: number; end?: number },
  ): Promise<Readable>;
  fileSize(key: string): Promise<number>;
  getDirectoryList(path: string): Promise<string[]>;
  scanFiles(_globPattern: string): Promise<Readable>;
  /** Bulk delete where the backend supports it; resolves to the count deleted. */
  fileDeleteBatch?(keys: string[]): Promise<number>;
  getUploadedPath(path: string): {
    path?: string;
    url?: string;
  };
}
