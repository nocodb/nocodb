import fs from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import Local from './Local';

// Stub the helpers: they pull in ESM-only deps that jest here can't load
jest.mock('~/helpers/attachmentHelpers', () => ({
  validateAndNormaliseLocalPath: (key: string) =>
    require('path').join(process.env.NC_TOOL_DIR, key),
}));
jest.mock('~/helpers/ncError', () => ({
  NcError: {
    _: new Proxy(
      {},
      {
        get: () => (msg: string) => {
          throw new Error(msg);
        },
      },
    ),
  },
}));
jest.mock('~/utils/pluginUtils', () => ({}));
jest.mock('~/utils/nc-config', () => ({}));

describe('Local storage', () => {
  let toolDir: string;
  let synced: string[];

  beforeEach(async () => {
    toolDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'nc-local-'));
    process.env.NC_TOOL_DIR = toolDir;

    // record every path whose handle gets fsynced
    synced = [];
    const open = fs.promises.open;
    jest
      .spyOn(fs.promises, 'open')
      .mockImplementation(async (...args: Parameters<typeof open>) => {
        const handle = await open(...args);
        const sync = handle.sync.bind(handle);
        handle.sync = async () => {
          await sync();
          synced.push(args[0] as string);
        };
        return handle;
      });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    delete process.env.NC_TOOL_DIR;
    await fs.promises.rm(toolDir, { recursive: true, force: true });
  });

  it('fileCreate syncs the file and every new dir before it resolves', async () => {
    const tmpFile = path.join(toolDir, 'upload.tmp');
    await fs.promises.writeFile(tmpFile, 'hello');
    const uploads = path.join(toolDir, 'nc', 'uploads');
    const dest = path.join(uploads, 'a', 'b', 'file.txt');

    await new Local().fileCreate('nc/uploads/a/b/file.txt', {
      path: tmpFile,
    } as any);

    expect(await fs.promises.readFile(dest, 'utf8')).toBe('hello');
    expect(fs.existsSync(tmpFile)).toBe(false);
    expect(synced).toEqual([
      dest,
      path.dirname(dest),
      path.join(uploads, 'a'),
      uploads,
      path.join(toolDir, 'nc'),
      toolDir,
    ]);

    // the dir exists now, so only the file and its dir need a sync
    synced = [];
    await fs.promises.writeFile(tmpFile, 'again');
    await new Local().fileCreate('nc/uploads/a/b/file2.txt', {
      path: tmpFile,
    } as any);
    expect(synced).toEqual([
      path.join(uploads, 'a', 'b', 'file2.txt'),
      path.dirname(dest),
    ]);
  });

  it('fileCreateByStream syncs the file and its dir before it resolves', async () => {
    await fs.promises.mkdir(path.join(toolDir, 'nc', 'uploads'), {
      recursive: true,
    });
    const dest = path.join(toolDir, 'nc', 'uploads', 'file.txt');

    await new Local().fileCreateByStream(
      'nc/uploads/file.txt',
      Readable.from(['hello']),
    );

    expect(await fs.promises.readFile(dest, 'utf8')).toBe('hello');
    expect(synced).toEqual([dest, path.dirname(dest)]);
  });
});
