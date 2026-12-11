import {
  type ColumnType,
  type FormulaType,
  type LinkToAnotherRecordType,
  type TableType,
  UITypes,
  getMemberPath,
  isLinksOrLTAR,
  ncIsArray,
  ncIsNullOrUndefined,
  ncIsString,
} from 'nocodb-sdk'

type GetMetaByKey = (baseId: string | undefined, tableIdOrTitle: string | undefined) => TableType | undefined

// Referenced types whose values never contain the "," the server joins a list with
const SPLITTABLE_LIST_UIDTS: string[] = [
  UITypes.Number,
  UITypes.Decimal,
  UITypes.Currency,
  UITypes.Percent,
  UITypes.Rating,
  UITypes.Duration,
  UITypes.Year,
  UITypes.Checkbox,
  UITypes.Date,
  UITypes.DateTime,
  UITypes.Time,
  UITypes.CreatedTime,
  UITypes.LastModifiedTime,
]

/** `{Tasks}.{Amount}` through a has-many/many-to-many link: one value per linked record */
export const isFormulaListResult = (column?: ColumnType) =>
  !!(column?.colOptions as FormulaType | undefined)?.parsed_tree?.isDataArray

/**
 * Items of a list result, or null when the referenced type renders the value as is
 * (text values may themselves contain the "," separator)
 */
export const getFormulaListItems = (value: unknown, uidt?: string): unknown[] | null => {
  if (!uidt || !SPLITTABLE_LIST_UIDTS.includes(uidt)) return null
  if (ncIsNullOrUndefined(value) || value === '') return []
  if (ncIsArray(value)) return value.filter((v) => !ncIsNullOrUndefined(v) && v !== '')
  if (!ncIsString(value)) return [value]
  return value
    .split(',')
    .map((v) => v.trim())
    .filter((v) => v !== '')
}

export interface FormulaReferencedColumnResolution {
  column?: ColumnType
  // linked tables still to load before the column can be resolved
  missing: { linkColumn: ColumnType; tableId: string; baseId: string }[]
}

const collectMemberPaths = (node: any, paths: string[][] = []): string[][] => {
  if (!node || typeof node !== 'object') return paths
  if (Array.isArray(node)) {
    node.forEach((n) => collectMemberPaths(n, paths))
    return paths
  }
  if (node.type === 'MemberExpression') {
    const path = getMemberPath(node)
    if (path) {
      paths.push(path.map((n: { name: string }) => n.name))
      return paths
    }
  }
  for (const key of ['arguments', 'object', 'left', 'right', 'argument', 'body']) {
    if (node[key]) collectMemberPaths(node[key], paths)
  }
  return paths
}

/**
 * The field a formula's `parsed_tree.referencedColumn` points at, from the table it
 * lives in: the formula's own table, or the end of a `{Link}.{Field}` path
 */
export const resolveFormulaReferencedColumn = (
  formulaColumn: ColumnType,
  meta: TableType | undefined,
  getMetaByKey: GetMetaByKey,
  depth = 0,
): FormulaReferencedColumnResolution => {
  const res: FormulaReferencedColumnResolution = { missing: [] }
  const parsedTree = (formulaColumn.colOptions as FormulaType | undefined)?.parsed_tree
  const referencedId = parsedTree?.referencedColumn?.id
  if (!referencedId || !meta || depth > 5) return res

  res.column = meta.columns?.find((c) => c.id === referencedId)
  if (res.column) return res

  for (const path of collectMemberPaths(parsedTree)) {
    let hopMeta: TableType | undefined = meta
    for (let i = 0; hopMeta && i < path.length - 1; i++) {
      const linkColumn = hopMeta.columns?.find((c) => c.id === path[i])
      const colOptions = linkColumn?.colOptions as LinkToAnotherRecordType | undefined
      if (!linkColumn || !colOptions?.fk_related_model_id) {
        hopMeta = undefined
        break
      }
      const baseId = colOptions.fk_related_base_id || hopMeta.base_id
      const nextMeta = getMetaByKey(baseId, colOptions.fk_related_model_id)
      if (!nextMeta && baseId) res.missing.push({ linkColumn, tableId: colOptions.fk_related_model_id, baseId })
      hopMeta = nextMeta
    }
    if (!hopMeta) continue

    res.column = hopMeta.columns?.find((c) => c.id === referencedId)
    if (res.column) return res

    // `{Tasks}.{Total}` where Total is itself a formula over a Tasks field
    const leaf = hopMeta.columns?.find((c) => c.id === path[path.length - 1])
    if (leaf?.uidt === UITypes.Formula) {
      const nested = resolveFormulaReferencedColumn(leaf, hopMeta, getMetaByKey, depth + 1)
      res.missing.push(...nested.missing)
      if (nested.column) {
        res.column = nested.column
        return res
      }
    }
  }
  return res
}

export interface FormulaDotPathMatch {
  // titles of the `{A}.{B}.` references before the cursor
  segments: string[]
  // whether the reference being typed started with `{`
  hasBrace: boolean
  // text typed after the last `.` (without the brace)
  partial: string
}

// `{Project}.{Client}.` / `{Project}.Cl` / `{Project}.{Cl` right before the cursor
const DOT_PATH_BEFORE_CURSOR = /((?:\{[^{}]+\}\s*\.\s*)+)(\{?)([^{}().,\s"'+\-*/&<>=!]*)$/

export const matchFormulaDotPath = (textBeforeCursor: string): FormulaDotPathMatch | null => {
  const match = textBeforeCursor.match(DOT_PATH_BEFORE_CURSOR)
  if (!match) return null

  return {
    segments: [...match[1]!.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]!),
    hasBrace: match[2] === '{',
    partial: match[3] ?? '',
  }
}

// `{Pro` (a field being typed) or a bare word like `SU`, not after a `.`
const FIRST_REFERENCE_BEFORE_CURSOR = /(?:^|[^\w}.{"'])(\{)([^{}]*)$|(?:^|[^\w}.{"'\d])([A-Za-z_]\w*)$/

/** The first reference being typed, which suggests from the current table */
export const matchFormulaFirstReference = (textBeforeCursor: string): FormulaDotPathMatch | null => {
  const match = textBeforeCursor.match(FIRST_REFERENCE_BEFORE_CURSOR)
  if (!match) return null
  if (match[1]) return { segments: [], hasBrace: true, partial: match[2] ?? '' }
  return { segments: [], hasBrace: false, partial: match[3] ?? '' }
}

/** Columns of the table a link field points to, from the loaded metas only */
export const getLinkedMetaColumns = (getMetaByKey: GetMetaByKey, linkColumn: ColumnType): ColumnType[] | undefined => {
  if (!isLinksOrLTAR(linkColumn)) return undefined
  const colOptions = linkColumn.colOptions as LinkToAnotherRecordType | undefined
  if (!colOptions?.fk_related_model_id) return undefined
  return getMetaByKey(colOptions.fk_related_base_id || linkColumn.base_id, colOptions.fk_related_model_id)?.columns
}

export interface FormulaReferenceSegment {
  // title between the braces
  title: string
  // offsets of `{` and just past `}`
  start: number
  end: number
}

/** A bare variable such as a rollup's `values`, outside strings, `{…}` and `.method` names */
export const findBareKeywordReferences = (text: string, keyword: string): FormulaReferenceSegment[] => {
  const result: FormulaReferenceSegment[] = []
  let i = 0
  while (i < text.length) {
    const ch = text[i]!
    if (ch === '"' || ch === "'") {
      i++
      while (i < text.length && text[i] !== ch) i += text[i] === '\\' ? 2 : 1
      i++
      continue
    }
    if (ch === '{') {
      const close = text.indexOf('}', i + 1)
      i = close === -1 ? text.length : close + 1
      continue
    }
    const word = /^\w+/.exec(text.slice(i))?.[0]
    if (!word) {
      i++
      continue
    }
    if (word === keyword && !/\.\s*$/.test(text.slice(0, i))) {
      result.push({ title: word, start: i, end: i + word.length })
    }
    i += word.length
  }
  return result
}

/** `{A}.{B}.{C}` chains in a formula, skipping string literals */
export const findFormulaReferenceChains = (text: string): FormulaReferenceSegment[][] => {
  const chains: FormulaReferenceSegment[][] = []
  let chain: FormulaReferenceSegment[] | null = null
  let i = 0

  const readReference = (at: number): FormulaReferenceSegment | null => {
    const close = text.indexOf('}', at + 1)
    const nextOpen = text.indexOf('{', at + 1)
    if (close === -1 || (nextOpen !== -1 && nextOpen < close)) return null
    return { title: text.slice(at + 1, close), start: at, end: close + 1 }
  }

  while (i < text.length) {
    const ch = text[i]
    if (ch === '"' || ch === "'") {
      chain = null
      i++
      while (i < text.length && text[i] !== ch) i += text[i] === '\\' ? 2 : 1
      i++
      continue
    }
    if (ch === '{') {
      const segment = readReference(i)
      if (!segment) {
        chain = null
        i++
        continue
      }
      if (!chain) {
        chain = []
        chains.push(chain)
      }
      chain.push(segment)
      i = segment.end
      // continue the chain only on `.{`
      const rest = text.slice(i).match(/^\s*\.\s*(?=\{)/)
      if (rest) i += rest[0].length
      else chain = null
      continue
    }
    chain = null
    i++
  }
  return chains
}
