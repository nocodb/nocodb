import type { CommentType } from 'nocodb-sdk'
import { decode as decodeHtmlEntities } from 'html-entities'
import { NcMarkdownParser } from '~/helpers/tiptap'
import { rewriteOutsideCode } from '~/helpers/tiptap-markdown/util/outsideCode'

/** One-line text of a comment for previews (pinned bar, resolved row); render it as text, not HTML. */
export function commentPlainText(commentItem: Pick<CommentType, 'comment'>) {
  const text = (commentItem.comment ?? '')
    .replace(/@\(([^)]+)\)/g, (_match, inner: string) => {
      const [, email, name] = inner.split('|')
      return `@${name || email || ''}`
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_~`>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  // Stored comments escape `<` as `&lt;`; decode last so a decoded `<b>` stays text.
  return decodeHtmlEntities(text, { scope: 'strict' })
}

const ASK_AI_TAG = /^\s*(Agreed|Open|Next)\s*:\s*/

/** Containers whose text keeps `[n]` as typed: code, and anything already interactive. */
const NO_CHIPS_IN = new Set(['CODE', 'PRE', 'A', 'BUTTON'])

/** Private-use mark inside `renderAskAiAnswer`'s `\\[n\\]` escapes, so only those are undone afterwards. */
const CITE_ESCAPE_MARK = '\uE001'

const ENCODED_CITE_ESCAPE_MARK = encodeURIComponent(CITE_ESCAPE_MARK)

/** A marked escape, with or without its backslashes (Markdown drops them except in indented code and raw HTML). */
const MARKED_CITE_ESCAPE = new RegExp(`\\\\?\\[${CITE_ESCAPE_MARK}(\\d+)\\\\?\\]`, 'g')

/** The same, percent-encoded in a link's href (markdown-it encodes the brackets; an autolink keeps the backslashes as `%5C`). */
const ENCODED_MARKED_CITE_ESCAPE = new RegExp(`(?:%5C)?%5B${ENCODED_CITE_ESCAPE_MARK}(\\d+)(?:%5C)?%5D`, 'gi')

/**
 * Undoes `renderAskAiAnswer`'s marked escapes and nothing else. A bare mark the model wrote stays: this runs after the
 * parser's sanitizer, so stripping it could build a URL that sanitizer never saw (`java\uE001script:` becoming
 * `javascript:` in this function's output). The template's v-dompurify-html is a second line, not the only one.
 */
function unmarkCiteEscapes(value: string) {
  return value.replace(MARKED_CITE_ESCAPE, '[$1]').replace(ENCODED_MARKED_CITE_ESCAPE, '%5B$1%5D')
}

/** A numeric link reference definition line with a URL destination (`<…>`, a scheme, `www.`, `/` or `#`). */
const CITATION_LINK_DEFINITION =
  /^ {0,3}\[\d+\]:[ \t]*(?:<[^>]*>|[a-z][\w+.-]*:\/\/\S*|(?:mailto|tel):\S+|www\.\S*|[/#]\S*)(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*$/i

const DROPPED_LINE = '\uE002'

/**
 * Drops numeric link reference definitions outside code so they don't show as text. Keeping citations from becoming
 * links is `renderAskAiAnswer`'s escaping, which also covers forms this doesn't match.
 */
export function stripCitationLinkDefinitions(markdown: string) {
  return rewriteOutsideCode(markdown, (line) => (CITATION_LINK_DEFINITION.test(line) ? DROPPED_LINE : line))
    .split('\n')
    .filter((line) => line !== DROPPED_LINE)
    .join('\n')
}

const BLOCK_TAGS = new Set(['P', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TR'])

/** Text that only joins two chips: `,` `;` `&` `/` a dash, `and`, `or`, `, and`. */
const CHIP_JOINER = /^\s*(?:,?\s*(?:and|or)|[,;&/\-\u2013\u2014])?\s*$/i

const CLOSING_BRACKET: Record<string, string> = { '(': ')', '[': ']' }

/**
 * Drops a chip and the space before it, keeping one space when a word follows, so `it [1].` copies as `it.`. Brackets
 * left empty go with it: `d ([1])` copies as `d`.
 */
function removeChip(chip: Element) {
  const before = chip.previousSibling
  const after = chip.nextSibling
  chip.remove()
  if (before?.nodeType !== Node.TEXT_NODE) return
  const closing = CLOSING_BRACKET[before.textContent!.slice(-1)]
  if (closing && after?.nodeType === Node.TEXT_NODE && after.textContent!.startsWith(closing)) {
    before.textContent = before.textContent!.slice(0, -1)
    after.textContent = after.textContent!.slice(1)
  }
  before.textContent = before.textContent!.replace(/\s+$/, '')
  if (before.textContent && after?.nodeType === Node.TEXT_NODE && /^[\p{L}\p{N}]/u.test(after.textContent ?? '')) {
    before.textContent += ' '
  }
}

/**
 * An Ask AI answer as copied, taken from its rendered HTML so it reads as shown: chips dropped, tags kept as
 * `Agreed:`, lists as `-` / `1.` with nesting indented, code kept as written, table cells tab-separated.
 */
export function askAiAnswerPlainText(html: string) {
  const doc = document.implementation.createHTMLDocument('')
  const root = doc.createElement('div')
  root.innerHTML = html

  const chips = Array.from(root.querySelectorAll('.nc-ask-ai-cite'))
  // A run of chips goes as one, joiners included: `c [1], [2][3].` copies as `c.`.
  for (const chip of chips) {
    const between = chip.nextSibling
    if (
      between?.nodeType === Node.TEXT_NODE &&
      CHIP_JOINER.test(between.textContent!) &&
      chips.includes(between.nextSibling as Element)
    ) {
      between.remove()
    }
  }
  chips.forEach(removeChip)
  root.querySelectorAll('.nc-ask-ai-tag').forEach((tag) => {
    tag.textContent = `${tag.textContent}:`
  })

  let out = ''
  // Where the last list marker ends: an item's first block (a paragraph in a list with blank lines between items, a
  // quote, code) stays on the marker's line.
  let markerEnd = -1
  // An item's later lines line up under its text.
  let indent = ''
  const atLineStart = () => !out || out.endsWith('\n')
  const breakLine = () => {
    if (!atLineStart()) out += '\n'
  }
  const newline = () => {
    if (out.length !== markerEnd) breakLine()
  }

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent!.replace(/\s+/g, ' ')
      if (out.length === markerEnd) out += text.trimStart()
      else if (atLineStart()) out += text.trim() ? indent + text.trimStart() : ''
      else out += text
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as Element
    switch (el.tagName) {
      case 'BR':
        // A table row stays on one line.
        out += el.closest('td, th') ? ' ' : '\n'
        return
      case 'PRE': {
        newline()
        const lines = el.textContent!.replace(/\n$/, '').split('\n')
        out += `${atLineStart() ? indent : ''}${lines.join(`\n${indent}`)}\n`
        return
      }
      case 'UL':
      case 'OL':
        newline()
        el.childNodes.forEach((child) => walk(child))
        return
      case 'LI': {
        const list = el.parentElement
        const marker =
          list?.tagName === 'OL'
            ? `${Array.from(list.children).indexOf(el) + (list instanceof HTMLOListElement ? list.start : 1)}. `
            : '- '
        const outer = indent
        breakLine()
        out += `${outer}${marker}`
        markerEnd = out.length
        indent = outer + ' '.repeat(marker.length)
        el.childNodes.forEach((child) => walk(child))
        indent = outer
        breakLine()
        return
      }
    }
    if (BLOCK_TAGS.has(el.tagName)) newline()
    el.childNodes.forEach((child) => walk(child))
    if (el.tagName === 'TD' || el.tagName === 'TH') out += '\t'
    if (BLOCK_TAGS.has(el.tagName)) newline()
  }
  // Top-level blocks are paragraphs apart, so a closing line pasted into Markdown doesn't join the last bullet.
  root.childNodes.forEach((child) => {
    if (out && child.nodeType === Node.ELEMENT_NODE) {
      breakLine()
      if (!out.endsWith('\n\n')) out += '\n'
    }
    walk(child)
  })

  return out
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/^\n+|\n+$/g, '')
}

function tagAnswerItem(li: Element, doc: Document) {
  let first: Node | null = li.firstChild
  while (first && first.nodeType === Node.TEXT_NODE && !first.textContent?.trim()) first = first.nextSibling
  // A paragraph wrapping the item's text (loose lists).
  const host = first?.nodeName === 'P' ? first : li
  let lead: Node | null = host === li ? first : host.firstChild
  while (lead && lead.nodeType === Node.TEXT_NODE && !lead.textContent?.trim()) lead = lead.nextSibling
  if (!lead) return

  let label: string | undefined
  if (lead.nodeName === 'STRONG') {
    // `**Agreed:**` or `**Agreed**:`
    const bold = lead.textContent?.trim().match(/^(Agreed|Open|Next):?$/)
    const after = lead.nextSibling
    if (bold && (lead.textContent!.trim().endsWith(':') || after?.textContent?.startsWith(':'))) {
      label = bold[1]
      if (after?.nodeType === Node.TEXT_NODE && after.textContent?.startsWith(':')) {
        after.textContent = after.textContent.slice(1)
      }
      const removed = lead
      lead = lead.nextSibling
      removed.parentNode?.removeChild(removed)
      if (lead?.nodeType === Node.TEXT_NODE) lead.textContent = lead.textContent!.replace(/^\s+/, ' ')
    }
  } else if (lead.nodeType === Node.TEXT_NODE) {
    const plain = lead.textContent?.match(ASK_AI_TAG)
    if (plain) {
      label = plain[1]
      lead.textContent = ` ${lead.textContent!.slice(plain[0].length)}`
    }
  }
  if (!label) return

  const tag = doc.createElement('span')
  tag.className = `nc-ask-ai-tag nc-ask-ai-tag-${label.toLowerCase()}`
  tag.textContent = label
  host.insertBefore(tag, host.firstChild)
}

/**
 * Decorates an Ask AI answer that is already sanitized HTML, on its DOM rather than its markup:
 * an `Agreed:`, `Open:` or `Next:` item prefix becomes a tag, and `[n]` in text becomes a chip for
 * `commentIds[n - 1]`. `[n]` in code or links, and numbers with no comment, stay as typed; a chip
 * for the same comment as the one just before it is dropped.
 */
export function decorateAskAiAnswer(html: string, commentIds: string[], citeLabel: (commentId: string) => string | undefined) {
  const doc = document.implementation.createHTMLDocument('')
  const root = doc.createElement('div')
  root.innerHTML = html

  for (const li of Array.from(root.querySelectorAll('li'))) tagAnswerItem(li, doc)

  // The escapes reach text (Markdown drops their backslashes, except in indented code and raw HTML) and attributes
  // (a link's href or title, raw HTML).
  const marked = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = marked.nextNode(); node; node = marked.nextNode()) {
    const text = node.textContent ?? ''
    const unmarked = unmarkCiteEscapes(text)
    if (unmarked !== text) node.textContent = unmarked
  }
  for (const el of Array.from(root.querySelectorAll('*'))) {
    for (const attr of Array.from(el.attributes)) {
      const value = unmarkCiteEscapes(attr.value)
      if (value !== attr.value) el.setAttribute(attr.name, value)
    }
  }

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const textNodes: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    let el = node.parentElement
    while (el && el !== root && !NO_CHIPS_IN.has(el.tagName)) el = el.parentElement
    if (el === root && /\[\d+\]/.test(node.textContent ?? '')) textNodes.push(node as Text)
  }

  for (const node of textNodes) {
    const text = node.textContent ?? ''
    const parts = doc.createDocumentFragment()
    let last = 0
    let lastChipId: string | null = null
    for (const match of text.matchAll(/\[(\d+)\]/g)) {
      const between = text.slice(last, match.index)
      const id = commentIds[+match[1] - 1]
      const label = id ? citeLabel(id) : undefined
      last = match.index! + match[0].length
      if (!id || !label) {
        parts.append(between, match[0])
        lastChipId = null
        continue
      }
      if (between) parts.append(between)
      if (id === lastChipId && !between.trim()) continue
      const chip = doc.createElement('button')
      chip.setAttribute('type', 'button')
      chip.className = 'nc-ask-ai-cite'
      chip.dataset.cite = id
      chip.textContent = label
      parts.append(chip)
      lastChipId = id
    }
    parts.append(text.slice(last))
    node.replaceWith(parts)
  }

  return root.innerHTML
}

/** An Ask AI answer's Markdown as display HTML, with tags and comment chips. */
export function renderAskAiAnswer(markdown: string, commentIds: string[], citeLabel: (commentId: string) => string | undefined) {
  // Escaped, `[n]` can't become a reference link in any form (a definition on the next line, inside a quote…).
  const escaped = rewriteOutsideCode(stripCitationLinkDefinitions(markdown), (line) =>
    line.replace(/(?<!\\)\[(\d+)\]/g, `\\[${CITE_ESCAPE_MARK}$1\\]`),
  )
  const html = NcMarkdownParser.parse(escaped, {}, true) ?? ''
  return decorateAskAiAnswer(html, commentIds, citeLabel)
}
