import mime from 'mime/lite';
import { Logger } from '@nestjs/common';
import { isSmartText, parseProp, UITypes } from 'nocodb-sdk';
import type { Model } from '~/models';
import type { NcContext } from '~/interface/config';
import { Column, FileReference, Hook, PresignedUrl, Source } from '~/models';
import Noco from '~/Noco';
import NcPluginMgrv2 from '~/helpers/NcPluginMgrv2';
import {
  attachmentRefResolvesToStorage,
  attachmentStorageRefs,
  filterHeldAttachments,
  holdAttachmentRefsInBase,
  sourcesSharingConnection,
} from '~/helpers/attachmentHelpers';
import { MetaTable } from '~/utils/globals';
import { chunkArray } from '~/utils/tsUtils';

export async function generateBaseIdMap(
  context: NcContext,
  source: Source,
  idMap: Map<string, string>,
) {
  idMap.set(source.base_id, source.base_id);
  idMap.set(source.id, `${source.base_id}::${source.id}`);
  const models = await source.getModels();

  for (const md of models) {
    idMap.set(md.id, `${source.base_id}::${source.id}::${md.id}`);
    await md.getColumns();
    for (const column of md.columns) {
      idMap.set(column.id, `${idMap.get(md.id)}::${column.id}`);
    }

    const hooks = await Hook.list(context, { fk_model_id: md.id });

    for (const hook of hooks) {
      idMap.set(hook.id, `${idMap.get(md.id)}::${hook.id}`);
    }
  }

  return models;
}

export function clearPrefix(text: string, prefix?: string) {
  if (!prefix || prefix.length === 0) return text;
  return text.replace(new RegExp(`^${prefix}_?`), '');
}

export function withoutNull(obj: any) {
  const newObj = {};
  let found = false;
  for (const [key, value] of Object.entries(obj)) {
    if (value !== null) {
      newObj[key] = value;
      found = true;
    }
  }
  if (!found) return null;
  return newObj;
}

export function reverseGet(map: Map<string, string>, vl: string) {
  for (const [key, value] of map.entries()) {
    if (vl === value) {
      return key;
    }
  }
  return undefined;
}

export function withoutId(obj: any): any {
  const { id, ...rest } = obj;
  return rest;
}

export function getParentIdentifier(id: string) {
  const arr = id.split('::');
  arr.pop();
  return arr.join('::');
}

export function getEntityIdentifier(id: string) {
  const arr = id.split('::');
  return arr.pop();
}

export function findWithIdentifier(map: Map<string, any>, id: string) {
  for (const key of map.keys()) {
    if (getEntityIdentifier(key) === id) {
      return map.get(key);
    }
  }
  return undefined;
}

export function generateUniqueName(name: string, names: string[]) {
  // if name is unique, return it
  if (!names.includes(name)) return name;
  // if name is not unique, add a number suffix
  let newName = name;
  let i = 1;
  while (names.includes(newName)) {
    newName = `${name}_${i}`;
    i++;
  }
  return newName;
}

type DroppedAttachmentKind =
  | 'attachment'
  | 'comment file'
  | 'form image'
  | 'interface image';

/** Views an import left out, by reason. */
export interface SkippedViews {
  personal: number;
}

// What a copy or import left out, so the job can tell whoever ran it.
export class DroppedAttachments {
  private readonly kinds = new Map<
    DroppedAttachmentKind,
    { count: number; places: Set<string> }
  >();

  add(kind: DroppedAttachmentKind, count: number, place?: string) {
    if (count <= 0) return;
    const entry = this.kinds.get(kind) ?? {
      count: 0,
      places: new Set<string>(),
    };
    entry.count += count;
    if (place) entry.places.add(place);
    this.kinds.set(kind, entry);
  }

  get count() {
    let total = 0;
    for (const { count } of this.kinds.values()) total += count;
    return total;
  }

  // e.g. "3 attachments in Orders, Customers; 1 form image"
  toString() {
    return [...this.kinds]
      .map(([kind, { count, places }]) => {
        const what = `${count} ${kind}${count === 1 ? '' : 's'}`;
        return places.size ? `${what} in ${[...places].join(', ')}` : what;
      })
      .join('; ');
  }
}

// Where copied attachments must already be held: a base, and optionally a user's own uploads.
export interface AttachmentHolder {
  baseId: string;
  sourceIds?: string[];
  userId?: string;
  // Only these source fields are checked; every field when unset.
  columnIds?: string[];
  // Every file the holder lacks is counted here.
  dropped: DroppedAttachments;
}

// Meta-source rows passed the write-time check, except in a field a conversion to Attachment hasn't cleaned yet; an external source's can be written straight into its database.
export async function sourceAttachmentHolder(
  context: NcContext,
  model: Model,
  dropped: DroppedAttachments,
): Promise<AttachmentHolder | null> {
  const source = await Source.get(context, model.source_id);
  if (!source?.isMeta()) {
    return {
      baseId: model.base_id,
      sourceIds: await sourcesSharingConnection(context, source),
      dropped,
    };
  }
  const uncleaned = (
    await Column.list(context, { fk_model_id: model.id })
  ).filter(
    (column) =>
      column.uidt === UITypes.Attachment &&
      column.internal_meta?.attachment_cleanup_pending,
  );
  return uncleaned.length
    ? {
        baseId: model.base_id,
        columnIds: uncleaned.map((column) => column.id),
        dropped,
      }
    : null;
}

// The attachments (or image refs) whose storage files the holder has a reference to.
export async function keepHeldAttachments<T>(
  attachments: T[],
  holder: AttachmentHolder,
): Promise<T[]> {
  const refs = attachments.flatMap(attachmentStorageRefs);
  if (!refs.length) return attachments;
  const held = await FileReference.listHeldFileUrls(holder, refs);
  return attachments.filter((attachment) =>
    attachmentStorageRefs(attachment).every((ref) => held.has(ref)),
  );
}

// Copied rows skip the write that holds SmartText images, so the target takes over the source table's.
export async function holdCopiedSmartTextImages(
  targetContext: NcContext,
  param: { sourceModel: Model; targetModel: Model; userId?: string },
) {
  const targetColumns = new Map(
    (await param.targetModel.getColumns()).map((column) => [
      column.column_name,
      column,
    ]),
  );
  const columnPairs = (await param.sourceModel.getColumns())
    .filter((column) => isSmartText(column))
    .map((column) => [column, targetColumns.get(column.column_name)] as const)
    .filter(([, target]) => target && isSmartText(target));
  if (!columnPairs.length) return;

  const targetSource = await Source.get(
    targetContext,
    param.targetModel.source_id,
  );
  const storage = (await NcPluginMgrv2.storageAdapter()).name;
  const liveRefs = (baseId: string, columnId: string) =>
    Noco.ncMeta
      .knexConnection(MetaTable.FILE_REFERENCES)
      .where('base_id', baseId)
      .where('fk_column_id', columnId)
      .where((qb) => qb.where('deleted', false).orWhereNull('deleted'));

  // Keyed to the target column, so a copy of this copy finds them too.
  for (const [sourceColumn, targetColumn] of columnPairs) {
    const fileUrls: string[] = await liveRefs(
      param.sourceModel.base_id,
      sourceColumn.id,
    )
      .distinct()
      .pluck('file_url');

    for (const batch of chunkArray(fileUrls, 500)) {
      const present = new Set<string>(
        await liveRefs(targetContext.base_id, targetColumn.id)
          .whereIn('file_url', batch)
          .distinct()
          .pluck('file_url'),
      );
      await FileReference.bulkInsert(
        targetContext,
        batch
          .filter((fileUrl) => !present.has(fileUrl))
          .map((fileUrl) => ({
            storage,
            file_url: fileUrl,
            file_size: 0,
            fk_user_id: param.userId ?? 'anonymous',
            source_id: targetSource?.id,
            fk_model_id: param.targetModel.id,
            fk_column_id: targetColumn.id,
            is_external: !targetSource?.isMeta(),
          })),
      );
    }
  }
}

// A trusted copy hands a form's banner and logo to the target base; an untrusted one drops those the holder lacks.
export async function copyFormImages<T extends Record<string, any>>(
  context: NcContext,
  form: T,
  param: { holder: AttachmentHolder | null; userId?: string },
): Promise<T> {
  if (!form) return form;
  const next: Record<string, any> = { ...form };
  for (const key of ['banner_image_url', 'logo_url']) {
    if (!next[key]) continue;
    const image = parseProp(next[key]);
    if (!param.holder) {
      await holdAttachmentRefsInBase(context, {
        refs: attachmentStorageRefs(image),
        userId: param.userId,
      });
    } else if (!(await keepHeldAttachments([image], param.holder)).length) {
      next[key] = null;
      param.holder.dropped.add('form image', 1);
    }
  }
  return next as T;
}

// Copied rows skip the write-time check: drops attachments the holder lacks from export JSON cells, returning the count.
export async function dropUnheldAttachments(
  rows: Record<string, unknown>[],
  attachmentColumns: string[],
  holder: AttachmentHolder,
): Promise<number> {
  const cells: { row: Record<string, unknown>; key: string; list: any[] }[] =
    [];

  for (const row of rows) {
    for (const key of attachmentColumns) {
      if (typeof row[key] !== 'string' || !row[key]) continue;
      let list: unknown;
      try {
        list = JSON.parse(row[key] as string);
      } catch {
        continue;
      }
      if (Array.isArray(list)) cells.push({ row, key, list });
    }
  }

  const refs = cells.flatMap((cell) =>
    cell.list.flatMap(attachmentStorageRefs),
  );
  if (!refs.length) return 0;
  const held = await FileReference.listHeldFileUrls(holder, refs);

  let dropped = 0;
  for (const cell of cells) {
    const kept = cell.list.filter((attachment) =>
      attachmentStorageRefs(attachment).every((ref) => held.has(ref)),
    );
    if (kept.length === cell.list.length) continue;
    dropped += cell.list.length - kept.length;
    cell.row[cell.key] = JSON.stringify(kept);
  }
  return dropped;
}

// Long enough for a large template's files to download before the links expire.
const TRANSFER_URL_EXPIRY_SECONDS = 4 * 60 * 60;
const MIGRATION_URL_EXPIRY_SECONDS = 24 * 60 * 60;

// Marks a signed URL as one that stops working, so a copy that fails is dropped
// instead of kept as a link. A fragment is never sent to the server.
export const TEMPORARY_URL_MARK = '#nc-temporary';

export interface TransferAttachment {
  url: string;
  title?: string;
  mimetype?: string;
  size?: number;
}

/** How a file this base holds reaches another instance; null leaves it out. */
export interface FileTransfer {
  prepare(attachment: any): Promise<TransferAttachment | null>;
  /** Notes for the import log, read once everything was sent. */
  warnings?(): string[];
}

const logger = new Logger('ExportImportHelpers');

const MAX_NAMED_FILES = 10;

/** Files that could not be copied: counted, and the first few named. */
export class FailedFiles {
  private readonly names: string[] = [];
  private count = 0;

  add(name?: unknown, place?: string) {
    this.count++;
    if (this.names.length >= MAX_NAMED_FILES) return;
    const label = typeof name === 'string' && name ? name : 'a file';
    this.names.push(place ? `${label} in ${place}` : label);
  }

  warnings(): string[] {
    if (!this.count) return [];
    const more = this.count - this.names.length;
    return [
      `${this.count} file(s) could not be copied: ${this.names.join(', ')}${
        more > 0 ? ` and ${more} more` : ''
      }`,
    ];
  }
}

/** Files travel as signed URLs the destination downloads. */
export function signedUrlTransfer(
  ncSiteUrl: string,
  { migration = false } = {},
): FileTransfer {
  const failed = new FailedFiles();
  const transfer: FileTransfer = {
    async prepare(attachment) {
      const copy = { ...attachment };
      await PresignedUrl.signAttachment({
        attachment: copy,
        expireSeconds: migration
          ? MIGRATION_URL_EXPIRY_SECONDS
          : TRANSFER_URL_EXPIRY_SECONDS,
      });
      const signed =
        copy.signedUrl ??
        (copy.signedPath ? `${ncSiteUrl}/${copy.signedPath}` : null);
      return {
        url: signed
          ? `${signed}${migration ? TEMPORARY_URL_MARK : ''}`
          : copy.url,
        title: copy.title,
        mimetype: copy.mimetype,
        size: copy.size,
      };
    },
  };
  if (!migration) return transfer;
  return {
    async prepare(attachment) {
      try {
        return await transfer.prepare(attachment);
      } catch (e) {
        logger.error(e?.message, e?.stack);
        failed.add(attachment?.title);
        return null;
      }
    },
    warnings: () => failed.warnings(),
  };
}

/**
 * For a copy to another instance: each attachment as an absolute URL
 * the destination can store from: signed for a download, or already uploaded
 * there. Only files this base holds are sent — the same rule reads apply — so a cell naming someone else's file can't hand it
 * out; external links pass through as they are.
 */
export async function signAttachmentsForTransfer(
  context: NcContext,
  attachments: any[],
  target: string | FileTransfer,
): Promise<TransferAttachment[]> {
  const held = await filterHeldAttachments(context, { attachments });
  const transfer =
    typeof target === 'string' ? signedUrlTransfer(target) : target;

  const prepared = await Promise.all(held.map((a) => transfer.prepare(a)));
  return prepared.filter(Boolean);
}

// `![alt](destination)` — SmartText stores images as markdown.
const MARKDOWN_IMAGE_RE = /!\[([^\]]*)\]\(([^)\s]+)\)/g;

/**
 * SmartText images point into this instance's storage. For a copy to another
 * instance, swap each held one for a signed absolute URL; an image the base
 * doesn't hold is reduced to its alt text.
 */
export async function signSmartTextImagesForTransfer(
  context: NcContext,
  markdown: string,
  target: string | FileTransfer,
): Promise<string> {
  if (typeof markdown !== 'string' || !markdown.includes('![')) return markdown;

  const paths = [...markdown.matchAll(MARKDOWN_IMAGE_RE)]
    .map((match) => match[2])
    .filter((path) => attachmentRefResolvesToStorage(path));
  if (!paths.length) return markdown;

  const held = await FileReference.listHeldFileUrls(
    { baseId: context.base_id },
    paths,
  );

  const signed = new Map<string, string>();
  for (const path of new Set(paths)) {
    if (!held.has(path)) continue;
    const [attachment] = await signAttachmentsForTransfer(
      context,
      [{ path, mimetype: mime.getType(path) ?? 'application/octet-stream' }],
      target,
    );
    if (attachment?.url) signed.set(path, attachment.url);
  }

  return markdown.replace(MARKDOWN_IMAGE_RE, (match, alt, path) => {
    if (!attachmentRefResolvesToStorage(path)) return match;
    const url = signed.get(path);
    return url ? `![${alt}](${url})` : alt;
  });
}

/**
 * The destination's half of {@link signSmartTextImagesForTransfer}: re-host
 * every absolute image URL and point the markdown at the copy. Returns the
 * storage paths now in use, which the caller holds for the column.
 */
export async function rehostSmartTextImages(
  markdown: string,
  rehost: (items: TransferAttachment[]) => Promise<any[]>,
): Promise<{ markdown: string; paths: string[] }> {
  if (typeof markdown !== 'string' || !markdown.includes('![')) {
    return { markdown, paths: [] };
  }

  const urls = [
    ...new Set(
      [...markdown.matchAll(MARKDOWN_IMAGE_RE)]
        .map((match) => match[2])
        .filter((url) => /^https?:\/\//i.test(url)),
    ),
  ];
  if (!urls.length) return { markdown, paths: [] };

  const rehosted = new Map<string, string>();
  const gone = new Set<string>();
  for (const url of urls) {
    const [attachment] = await rehost([{ url }]);
    if (!attachment) gone.add(url);
    const ref = attachment?.path ?? attachment?.url;
    if (ref && ref !== url) rehosted.set(url, ref);
  }

  return {
    markdown: markdown.replace(MARKDOWN_IMAGE_RE, (match, alt, url) =>
      rehosted.has(url)
        ? `![${alt}](${rehosted.get(url)})`
        : gone.has(url)
        ? alt
        : match,
    ),
    paths: [...rehosted.values()].filter((ref) =>
      attachmentRefResolvesToStorage(ref),
    ),
  };
}
