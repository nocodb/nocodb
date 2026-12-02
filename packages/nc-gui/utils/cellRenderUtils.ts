import type { ColumnType, LinkToAnotherRecordType } from 'nocodb-sdk'
import type { FunctionalComponent } from 'vue'
import {
  RelationTypes,
  isAI,
  isAttachment,
  isAutoNumber,
  isBarcode,
  isBoolean,
  isBt,
  isBtLikeV2Junction,
  isButton,
  isColour,
  isCount,
  isCreatedOrLastModifiedByCol,
  isCreatedOrLastModifiedTimeCol,
  isCurrency,
  isDate,
  isDateTime,
  isDecimal,
  isDuration,
  isEmail,
  isFloat,
  isFormula,
  isGeoData,
  isHm,
  isInt,
  isJSON,
  isLink,
  isLookup,
  isMMOrMMLike,
  isMultiSelect,
  isOo,
  isPercent,
  isPhoneNumber,
  isPrimary,
  isQrCode,
  isRating,
  isRollup,
  isSingleSelect,
  isString,
  isSystemColumn,
  isTextArea,
  isTime,
  isURL,
  isUUID,
  isUser,
  isYear,
} from 'nocodb-sdk'

export type CellRenderType =
  | 'ai'
  | 'textarea'
  | 'geoData'
  | 'uuid'
  | 'integer'
  | 'checkbox'
  | 'attachment'
  | 'singleSelect'
  | 'multiSelect'
  | 'datePicker'
  | 'yearPicker'
  | 'timePicker'
  | 'dateTimePicker'
  | 'rating'
  | 'duration'
  | 'email'
  | 'url'
  | 'phoneNumber'
  | 'percent'
  | 'currency'
  | 'colour'
  | 'user'
  | 'decimal'
  | 'float'
  | 'text'
  | 'json'

export type VirtualCellRenderType =
  | 'link'
  | 'hm'
  | 'mm'
  | 'bt'
  | 'oo'
  | 'rollup'
  | 'formula'
  | 'qrCode'
  | 'barcode'
  | 'count'
  | 'lookup'
  | 'button'
  | 'createdOrLastModifiedTimeCol'
  | 'createdOrLastModifiedByCol'

// Renders only its default slot: stands in for a wrapper (dropdown, tooltip) a display cell doesn't need.
export const SlotPassthrough: FunctionalComponent = (_props, { slots }) => slots.default?.()

SlotPassthrough.inheritAttrs = false

// localStorage `nc-cell-display=legacy` renders every display cell through the full Cell/VirtualCell.
export const isLegacyCellDisplay = (() => {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('nc-cell-display') === 'legacy'
  } catch {
    return false
  }
})()

export function getCellRenderType(column: ColumnType, abstractType?: unknown): CellRenderType {
  if (isAI(column)) return 'ai'
  if (isTextArea(column)) return 'textarea'
  if (isGeoData(column)) return 'geoData'
  if (isUUID(column)) return 'uuid'
  if (isAutoNumber(column)) return 'integer'
  if (isBoolean(column, abstractType)) return 'checkbox'
  if (isAttachment(column)) return 'attachment'
  if (isSingleSelect(column)) return 'singleSelect'
  if (isMultiSelect(column)) return 'multiSelect'
  if (isDate(column, abstractType)) return 'datePicker'
  if (isYear(column, abstractType)) return 'yearPicker'
  // Time before DateTime: a lookup formatting override sets uidt=Time but keeps the source's datetime abstract type.
  if (isTime(column, abstractType)) return 'timePicker'
  if (isDateTime(column, abstractType)) return 'dateTimePicker'
  if (isRating(column)) return 'rating'
  if (isDuration(column)) return 'duration'
  if (isEmail(column)) return 'email'
  if (isURL(column)) return 'url'
  if (isPhoneNumber(column)) return 'phoneNumber'
  if (isPercent(column)) return 'percent'
  if (isCurrency(column)) return 'currency'
  if (isColour(column)) return 'colour'
  if (isUser(column)) return 'user'
  if (isDecimal(column)) return 'decimal'
  if (isInt(column, abstractType)) return 'integer'
  if (isFloat(column, abstractType)) return 'float'
  if (isString(column, abstractType)) return 'text'
  if (isJSON(column)) return 'json'
  return 'text'
}

export interface CellRenderContext {
  isForm: boolean
  isGrid: boolean
  isCalendar: boolean
  isSurveyForm: boolean
  isEditColumnMenu: boolean
  isExpandedFormOpen: boolean
  isUnderLTAR: boolean
  isUnderLookup: boolean
  isPublic: boolean
}

export function getCellClassName(
  column: ColumnType,
  cellType: CellRenderType,
  ctx: CellRenderContext,
  { virtual, isNumericField }: { virtual?: boolean; isNumericField: boolean },
): string {
  let className = `nc-cell-${(column?.uidt || 'default').toLowerCase()}`

  if (isPrimary(column) && !virtual && !ctx.isForm && !ctx.isCalendar) {
    className += ' nc-display-value-cell'
  }

  if (
    ctx.isGrid &&
    isNumericField &&
    !ctx.isEditColumnMenu &&
    !ctx.isForm &&
    !ctx.isExpandedFormOpen &&
    cellType !== 'rating' &&
    cellType !== 'yearPicker'
  ) {
    className += ' nc-grid-numeric-cell-right'
  }

  // One height utility only — h-10 and h-full tie on specificity, so emission order would decide.
  const isFormFixedHeight =
    !ctx.isEditColumnMenu && ctx.isForm && !virtual && cellType !== 'attachment' && cellType !== 'textarea' && cellType !== 'ai'

  className += isFormFixedHeight ? ' h-10' : ' h-full'

  if ((ctx.isForm && isNumericField && ctx.isExpandedFormOpen) || ctx.isEditColumnMenu) {
    className += ' nc-grid-numeric-cell-left'
  }

  if (cellType === 'textarea' && (ctx.isForm || ctx.isSurveyForm) && !ctx.isUnderLTAR && !ctx.isUnderLookup) {
    className += ' !min-h-30'
  }

  if (cellType === 'ai') {
    className += ' nc-cell-longtext-ai'
  }

  return className
}

// Lock overlay only at the root level of a cell, else it covers nested values.
export function showCellLockedOverlay(column: ColumnType, cellType: CellRenderType, ctx: CellRenderContext, readOnly: boolean) {
  return (
    !ctx.isUnderLookup &&
    !ctx.isUnderLTAR &&
    ((ctx.isPublic && readOnly && !ctx.isForm) || isSystemColumn(column)) &&
    cellType !== 'attachment' &&
    cellType !== 'textarea' &&
    cellType !== 'ai' &&
    cellType !== 'json' &&
    cellType !== 'geoData'
  )
}

export function getVirtualCellRenderType(column: ColumnType): VirtualCellRenderType | undefined {
  if (isBtLikeV2Junction(column)) {
    const opts = column.colOptions as LinkToAnotherRecordType
    if (opts?.type === RelationTypes.ONE_TO_ONE) return 'oo'
    return 'bt'
  }
  if (isLink(column)) return 'link'
  if (isHm(column)) return 'hm'
  if (isMMOrMMLike(column)) return 'mm'
  if (isBt(column)) return 'bt'
  if (isOo(column)) return 'oo'
  if (isRollup(column)) return 'rollup'
  if (isFormula(column)) return 'formula'
  if (isQrCode(column)) return 'qrCode'
  if (isBarcode(column)) return 'barcode'
  if (isCount(column)) return 'count'
  if (isLookup(column)) return 'lookup'
  if (isButton(column)) return 'button'
  if (isCreatedOrLastModifiedTimeCol(column)) return 'createdOrLastModifiedTimeCol'
  if (isCreatedOrLastModifiedByCol(column)) return 'createdOrLastModifiedByCol'
}
