import { open } from 'fs/promises';
import path from 'path';
import { UITypes } from 'nocodb-sdk';
import type { Column } from '~/models';
import type { AbuseSignal } from '~/helpers/abuseSignals';
import {
  abuseSignalsActive,
  emitAbuseSignal,
  isAutomatedUser,
} from '~/helpers/abuseSignals';
import { neverThrows } from '~/helpers/neverThrows';
import { isReplay } from '~/helpers/replayScope';

export type XssPattern = 'script_tag' | 'event_handler' | 'javascript_url';

type XssWhere =
  | 'table_name'
  | 'column_name'
  | 'column_default'
  | 'cell'
  | 'svg';

const MAX_STRING_CHARS = 64 * 1024;
const MAX_REQUEST_CHARS = 1024 * 1024;
// Charged per cell, so many tiny cells use up the budget too.
const CELL_COST = 16;
// Read from each end of the file.
const MAX_SVG_BYTES = 256 * 1024;
const SVG_OVERLAP_BYTES = 1024;

const JS_SCHEME = /javascript:/i;
const SCRIPT_TAG = /<(?:[a-z][\w-]{0,20}:)?script(?=[\s/>]|$)/i;
// What a probe runs and an embed, a form or pasted code (`onClick={save}`) seldom
// does. The names are also plain words, so they count only where called or passed.
const PROBE =
  /\b(?:alert|prompt|confirm|print|eval|atob)\b["'\])]*(?:\s*[(`]|&(?:#|lpar))|\(\s*(?:alert|prompt|confirm|eval)\s*\)|document\.(?:cookie|domain)|fromCharCode/i;
const TAG_OPEN = /<[a-z][^\s/>]*/gi;
const ATTRIBUTE =
  /[\s/"'=]*([^\s/>=]+)(?:\s*=\s*("[^"]*"?|'[^']*'?|[^\s>]*))?/y;
const TAG_CLOSE = /[\s/"'=]*>/y;

// Real DOM events only: XML has attributes such as `online` and `ongoing`.
const EVENT_ATTRIBUTE =
  /^on(?:abort|after|animation|auxclick|before|begin|blur|cancel|canplay|change|click|close|contextmenu|copy|cut|dblclick|drag|drop|durationchange|emptied|end|error|focus|formdata|fullscreen|gotpointer|hashchange|input|invalid|key|load|lostpointer|message|mouse|offline|online$|page|paste|pause|play|pointer|popstate|progress|ratechange|readystate|repeat|reset|resize|scroll|search|seek|select|show|slotchange|stalled|start|storage|submit|suspend|timeupdate|toggle|touch|transition|unhandled|unload|volumechange|waiting|webkit|wheel)/i;

const URL_ATTRIBUTES = new Set([
  'href',
  'xlink:href',
  'src',
  'action',
  'formaction',
  'data',
  'to',
  'from',
  'values',
]);

// Common in scraped links, and they run nothing.
const INERT_JS_URL = /^(?:void\(?0\)?)?;?\)?$/i;

/** What the browser reads as the URL: entities decoded, control characters dropped. */
function normalizeUrlAttribute(value: string): string {
  return value
    .slice(0, 300)
    .replace(/^["']|["']$/g, '')
    .replace(/&#(x[0-9a-f]{1,6}|\d{1,7});?/gi, (entity, code: string) => {
      const point = /^x/i.test(code) ? parseInt(code.slice(1), 16) : +code;
      return point <= 0x10ffff ? String.fromCodePoint(point) : entity;
    })
    .replace(/&colon;/gi, ':')
    .replace(/&(?:tab|newline);/gi, '')
    .replace(/[^!-\uffff]/g, '');
}

function isScriptUrlAttribute(value: string): boolean {
  const url = normalizeUrlAttribute(value);
  return (
    /^javascript:/i.test(url) &&
    !INERT_JS_URL.test(url.slice('javascript:'.length))
  );
}

/** Tells `javascript:alert(1)` from a title such as `JavaScript: The Good Parts`. */
function looksLikeCode(afterScheme: string): boolean {
  const [first] = afterScheme.split(/\s/, 1);
  if (INERT_JS_URL.test(first)) {
    return /^\s+(?:alert|confirm|prompt|eval|fetch|document|window|top|self|import)\s?[.([`]/i.test(
      afterScheme,
    );
  }
  return /[(`=]|\/\/|\/\*|%28|%0a|%0d/i.test(first);
}

/** A bare url or a markdown link target; inside a tag, attributes are read instead. */
function hasScriptUrl(text: string): boolean {
  for (const { index } of text.matchAll(/javascript:/gi)) {
    const before = text.slice(Math.max(0, index - 20), index);
    const isUrl =
      (index <= 20 && !before.trim()) || /\]\(\s{0,10}<?$/.test(before);
    const start = index + 'javascript:'.length;
    if (isUrl && looksLikeCode(text.slice(start, start + 200))) return true;
  }
  return false;
}

/** Reads each tag's attributes once, left to right, so the scan stays linear. */
function matchTagAttributes(text: string): XssPattern | undefined {
  TAG_OPEN.lastIndex = 0;
  while (TAG_OPEN.exec(text)) {
    let position = TAG_OPEN.lastIndex;
    let found: XssPattern | undefined;
    let lastValue = '';

    for (;;) {
      ATTRIBUTE.lastIndex = position;
      const attribute = ATTRIBUTE.exec(text);
      if (!attribute) break;
      position = ATTRIBUTE.lastIndex;
      const [, name, value = ''] = attribute;
      lastValue = value;
      if (found) continue;
      if (EVENT_ATTRIBUTE.test(name) && /[^\s"']/.test(value)) {
        found = 'event_handler';
      } else if (
        URL_ATTRIBUTES.has(name.toLowerCase()) &&
        isScriptUrlAttribute(value)
      ) {
        found = 'javascript_url';
      }
    }

    TAG_CLOSE.lastIndex = position;
    // An unclosed tag is prose (`a <b and onload = x`), unless it ends in the
    // `//` payloads use to borrow the page's next `>`.
    if (found && (TAG_CLOSE.test(text) || lastValue.endsWith('//'))) {
      return found;
    }
    TAG_OPEN.lastIndex = position;
  }
  return undefined;
}

/** The XSS pattern in a string, if any. Linear time; reads at most `maxChars`. */
export function matchXss(
  value: string,
  maxChars = MAX_STRING_CHARS,
): XssPattern | undefined {
  const text = value.length > maxChars ? value.slice(0, maxChars) : value;
  const hasTag = text.includes('<');
  if (!hasTag && !JS_SCHEME.test(text)) return undefined;

  if (hasTag) {
    if (SCRIPT_TAG.test(text)) return 'script_tag';
    const pattern = matchTagAttributes(text);
    if (pattern) return pattern;
  }
  return hasScriptUrl(text) ? 'javascript_url' : undefined;
}

/** `text` is what was matched, to tell a probe from ordinary markup. */
function report(
  where: XssWhere,
  pattern: XssPattern,
  text: string,
  ids: AbuseSignal['evidence'] = {},
): 'xss.payload' | 'xss.markup' {
  const kind = PROBE.test(text) ? 'xss.payload' : 'xss.markup';
  emitAbuseSignal({
    kind,
    target: [where, ...Object.values(ids)].join(':'),
    evidence: { where, pattern, ...ids },
  });
  return kind;
}

/** Reports the names, or field defaults, that carry a payload, up to the first high one. */
export const reportXssInNames = neverThrows(
  (
    where: 'table_name' | 'column_name' | 'column_default',
    names: unknown[],
    ids?: AbuseSignal['evidence'],
  ) => {
    // A replay (undo, redo, merge) writes back what somebody else may have written.
    if (!abuseSignalsActive() || isReplay()) return;
    const maxChars = where === 'column_default' ? MAX_STRING_CHARS : 1024;
    for (const name of names) {
      if (typeof name !== 'string') continue;
      const text = name.slice(0, maxChars);
      const pattern = matchXss(text, maxChars);
      if (pattern && report(where, pattern, text, ids) === 'xss.payload')
        return;
    }
  },
);

/** As the clients fill a new row's cell with it. */
function defaultText(cdf: unknown): string | undefined {
  return typeof cdf === 'string' ? cdf.replace(/^['"]|['"]$/g, '') : undefined;
}

/** For a field about to be created or changed. An unchanged default isn't reported. */
export const reportXssInDefault = neverThrows(
  (
    column: { title?: string; cdf?: unknown } | undefined,
    stored?: Pick<Column, 'cdf' | 'id' | 'fk_model_id'>,
  ) => {
    const text = defaultText(column?.cdf);
    if (text === undefined || text === defaultText(stored?.cdf)) return;
    reportXssInNames(
      'column_default',
      [text],
      stored && { table_id: stored.fk_model_id, column_id: stored.id },
    );
  },
);

// Characters left to inspect per request; 0 once a payload was reported.
const budgets = new WeakMap<object, number>();

/**
 * Inspects one row about to be written, keyed by column name. Rich text is
 * skipped: it stores markup by design. So is text the user didn't write: a cell
 * sent back unchanged, the field's default, which clients send with new rows,
 * AI output (`system`), an undo or merge, and what an automation writes.
 */
export const reportXssInRecord = neverThrows(
  (
    request: unknown,
    columns: Column[],
    data: Record<string, unknown>,
    oldData?: Record<string, unknown>,
  ) => {
    if (!abuseSignalsActive() || !data || isReplay()) return;
    const { system, user } = (request ?? {}) as {
      system?: boolean;
      user?: unknown;
    };
    if (system || isAutomatedUser(user)) return;

    const key = request && typeof request === 'object' ? request : data;
    let budget = budgets.get(key) ?? MAX_REQUEST_CHARS;
    if (budget <= 0) return;

    for (const column of columns) {
      const value = data[column.column_name];
      if (typeof value !== 'string') continue;
      if (
        column.uidt === UITypes.LongText &&
        (column.meta?.richMode || column.meta?.smartMode)
      )
        continue;

      budget -= Math.min(value.length, MAX_STRING_CHARS) + CELL_COST;
      const pattern = matchXss(value);
      if (
        pattern &&
        value !== oldData?.[column.title] &&
        value !== column.cdf &&
        value !== defaultText(column.cdf)
      ) {
        const kind = report('cell', pattern, value.slice(0, MAX_STRING_CHARS), {
          table_id: column.fk_model_id,
          column_id: column.id,
        });
        // An embed must not hide a payload after it.
        if (kind === 'xss.payload') budget = 0;
      }
      if (budget <= 0) break;
    }
    budgets.set(key, budget);
  },
);

function isSvg(mimetype?: string, fileName?: unknown): boolean {
  return (
    /^image\/svg/i.test(mimetype ?? '') ||
    path.extname(String(fileName ?? '')).toLowerCase() === '.svg'
  );
}

type SvgEncoding = 'utf8' | 'utf16le' | 'utf16be';

function svgEncoding(start: Buffer): SvgEncoding {
  if (start[0] === 0xff && start[1] === 0xfe) return 'utf16le';
  if (start[0] === 0xfe && start[1] === 0xff) return 'utf16be';
  return 'utf8';
}

function decodeSvg(bytes: Buffer, encoding: SvgEncoding): string {
  if (encoding !== 'utf16be') return bytes.toString(encoding);
  const even = bytes.subarray(0, bytes.length - (bytes.length % 2));
  return Buffer.from(even).swap16().toString('utf16le');
}

/** Where the last part starts; even, so UTF-16 stays aligned. */
function svgEndOffset(size: number): number {
  const offset = Math.max(
    MAX_SVG_BYTES - SVG_OVERLAP_BYTES,
    size - MAX_SVG_BYTES,
  );
  return offset - (offset % 2);
}

/** Decodes only the two ends. Base64 is cut at whole groups of 4 characters. */
function svgEndsOfString(
  content: string,
  encoding: BufferEncoding = 'utf8',
): [start: Buffer, end: Buffer] {
  const isBase64 = encoding === 'base64';
  const size = isBase64 ? Math.floor((content.length * 3) / 4) : content.length;
  // 6 bytes are 8 characters, and keep UTF-16 aligned.
  const at = (bytes: number) => (isBase64 ? Math.floor(bytes / 6) * 8 : bytes);
  return [
    Buffer.from(content.slice(0, at(MAX_SVG_BYTES)), encoding),
    content.length > at(MAX_SVG_BYTES)
      ? Buffer.from(content.slice(at(svgEndOffset(size))), encoding)
      : Buffer.alloc(0),
  ];
}

/** `end` is empty when `start` is the whole file. */
function reportXssInSvg(start: Buffer, end: Buffer): void {
  const encoding = svgEncoding(start);
  for (const bytes of [start, end]) {
    const text = decodeSvg(bytes, encoding);
    const pattern = matchXss(text, text.length);
    if (pattern && report('svg', pattern, text) === 'xss.payload') return;
  }
}

/** For an SVG already in memory; any other file is ignored. */
export const reportXssInSvgContent = neverThrows(
  (
    content: unknown,
    file: { mimetype?: string; fileName?: string; encoding?: BufferEncoding },
  ) => {
    if (!abuseSignalsActive() || !isSvg(file.mimetype, file.fileName)) return;
    if (typeof content === 'string') {
      reportXssInSvg(...svgEndsOfString(content, file.encoding));
    } else if (Buffer.isBuffer(content)) {
      reportXssInSvg(
        content.subarray(0, MAX_SVG_BYTES),
        content.length > MAX_SVG_BYTES
          ? content.subarray(svgEndOffset(content.length))
          : Buffer.alloc(0),
      );
    }
  },
);

/** For an upload on disk. Reads both ends of it through its own handle. */
export async function reportXssInSvgFile(
  filePath: string | undefined,
  file: { mimetype?: string; fileName?: string },
): Promise<void> {
  if (
    !filePath ||
    !abuseSignalsActive() ||
    !isSvg(file.mimetype, file.fileName)
  )
    return;
  try {
    const handle = await open(filePath, 'r');
    try {
      const read = async (offset: number) => {
        const { buffer, bytesRead } = await handle.read(
          Buffer.alloc(MAX_SVG_BYTES),
          0,
          MAX_SVG_BYTES,
          offset,
        );
        return buffer.subarray(0, bytesRead);
      };
      const { size } = await handle.stat();
      reportXssInSvg(
        await read(0),
        size > MAX_SVG_BYTES ? await read(svgEndOffset(size)) : Buffer.alloc(0),
      );
    } finally {
      await handle.close();
    }
  } catch {
    // The upload reports its own file errors.
  }
}
