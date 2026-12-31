import path from 'path';
import os from 'os';
import axios from 'axios';
import { OperationSource } from 'nocodb-sdk';
import type fs from 'fs';
import type { Readable } from 'stream';
import type { AxiosResponse, RawAxiosRequestHeaders } from 'axios';
import { getFilteredAgents } from '~/utils/ssrf';
import { NcError } from '~/helpers/ncError';
import { NC_ATTACHMENT_FIELD_SIZE } from '~/constants';

export function generateTempFilePath() {
  return path.join(os.tmpdir(), 'temp.txt');
}

export async function waitForStreamClose(
  stream: fs.WriteStream,
): Promise<void> {
  return new Promise((resolve, reject) => {
    stream
      .once('finish', () => {
        resolve();
      })
      .once('error', (err) => {
        reject(err);
      });
    stream.end();
  });
}

const DEFAULT_ATTACHMENT_URL_TIMEOUT = 5 * 1000;
const MAX_URL_PROBE_TIMEOUT = 30 * 1000;
// Node timers fire at once past this, and AbortSignal.timeout throws past 2^32.
const MAX_TIMER_DELAY = 2 ** 31 - 1;

/**
 * Axios options that end a fetch from a user-supplied URL after a total time.
 * `timeout` alone only fires on an idle socket, so a source that keeps sending
 * a few bytes needs the abort signal. A HEAD `probe` gets less time. `atLeast`
 * (ms) is for work that nobody waits for in a request.
 */
export function attachmentUrlDeadline({
  probe,
  atLeast = 0,
}: { probe?: boolean; atLeast?: number } = {}) {
  const parsed = parseInt(process.env.NC_ATTACHMENT_URL_TIMEOUT, 10);
  const total = Math.min(
    Math.max(parsed > 0 ? parsed : DEFAULT_ATTACHMENT_URL_TIMEOUT, atLeast),
    MAX_TIMER_DELAY,
  );
  const timeout = probe ? Math.min(total, MAX_URL_PROBE_TIMEOUT) : total;
  return { timeout, signal: AbortSignal.timeout(timeout) };
}

type UrlDeadline = ReturnType<typeof attachmentUrlDeadline>;

const isTimeout = (e, { signal }: UrlDeadline) =>
  signal.aborted ||
  e?.code === 'ETIMEDOUT' ||
  (e?.code === 'ECONNABORTED' && /^timeout/.test(e.message));

/** Reports a download that failed on the source's side. */
export function sourceFetchFailed(e, deadline: UrlDeadline): never {
  if (isSizeCapError(e)) fileTooLarge();
  NcError.badRequest(
    `Could not fetch the file: ${
      isTimeout(e, deadline)
        ? `timed out after ${Math.round(deadline.timeout / 1000)}s`
        : e?.message
    }`,
  );
}

/**
 * Rejects when `stream` fails. Race a storage write against it: some adapters
 * wait forever on a stream that errors.
 */
export function streamFailure(stream: Readable): Promise<never> {
  const failure = new Promise<never>((_, reject) => {
    stream.on('error', reject);
  });
  // The stream can fail before anything awaits this.
  failure.catch(() => {});
  return failure;
}

const isSizeCapError = (e) => /maxContentLength/.test(e?.message);

const fileTooLarge = (): never =>
  NcError.get().invalidRequestBody(
    `File is too large. Maximum allowed size is ${(
      NC_ATTACHMENT_FIELD_SIZE /
      (1024 * 1024)
    ).toFixed(2)} MB`,
  );

// Downloads `url` for `fileCreateByUrl` and hands it to `write`. Source
// failures come back as 400s, so a storage failure is never blamed on the URL.
export async function fetchSourceFile<T>(
  url: string,
  {
    buffer,
    headers,
    source = OperationSource.PLUGINS,
    timeout,
  }: {
    buffer?: boolean;
    headers?: RawAxiosRequestHeaders;
    source?: OperationSource;
    /** At least this long for the whole download, in ms. */
    timeout?: number;
  },
  write: (response: AxiosResponse) => Promise<T>,
): Promise<T> {
  const deadline = attachmentUrlDeadline({ atLeast: timeout });
  let response: AxiosResponse;
  try {
    response = await axios.get(url, {
      ...getFilteredAgents({ url, source }),
      responseType: buffer ? 'arraybuffer' : 'stream',
      maxContentLength: NC_ATTACHMENT_FIELD_SIZE,
      headers,
      ...deadline,
    });
  } catch (e) {
    if (e?.response?.status) {
      NcError.badRequest(
        `Could not fetch the file: the source responded with HTTP ${e.response.status}`,
      );
    }
    if (isSizeCapError(e) || isTimeout(e, deadline)) {
      sourceFetchFailed(e, deadline);
    }
    NcError._.storageFileCreateError(
      `Failed to create file from URL: ${e?.message}`,
    );
  }

  if (buffer) return await write(response);

  // A streamed body can still fail mid-write, inside the storage upload.
  let streamError;
  response.data.on('error', (e) => (streamError ??= e));

  try {
    return await Promise.race([write(response), streamFailure(response.data)]);
  } catch (e) {
    if (streamError) sourceFetchFailed(streamError, deadline);
    throw e;
  }
}
