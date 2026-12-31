import { parseStoredDate } from 'nocodb-sdk'
import { defaultOffscreen2DContext, isBoxHovered, renderSingleLineText, renderTagLabel, truncateText } from '../utils/canvas'
import { cachedDateText, localOffsetKey } from '~/utils/dateTextCache'
import { parseFlexibleDate } from '~/utils/datetimeUtils'
const defaultDateFormat = 'YYYY-MM-DD'

export const DateCellRenderer: CellRenderer = {
  render: (ctx, props) => {
    const {
      column,
      value,
      x,
      y,
      width,
      height,
      pv,
      padding,
      textColor = themeV4Colors.gray['600'],
      getColor,
      selected,
      readonly,
    } = props

    const dateFormat = parseProp(column?.meta)?.date_format ?? defaultDateFormat
    let formattedDate = ''

    if (!value && selected && !readonly) {
      ctx.fillStyle = getColor(themeV4Colors.gray['400'])
      ctx.font = '450 13px Inter'
      ctx.textBaseline = 'middle'
      const placeholderY = Math.max(y, 36)
      const truncatedFormat = truncateText(ctx, dateFormat, width - padding * 2)
      ctx.fillText(truncatedFormat, x + padding, placeholderY + 16)
      return { x, y: placeholderY }
    }

    if (value) {
      formattedDate = cachedDateText(`d|${value}|${dateFormat}|${localOffsetKey()}`, () => {
        const date = parseStoredDate(value, defaultDateFormat)
        if (date.isValid()) return date.format(dateFormat)
        return parseFlexibleDate(value)?.format(dateFormat) ?? ''
      })
    }

    if (!formattedDate) {
      return {
        x,
        y,
      }
    }

    if (props.tag?.renderAsTag) {
      return renderTagLabel(ctx, { ...props, text: formattedDate })
    } else {
      const { x: xOffset, y: yOffset } = renderSingleLineText(ctx, {
        x: x + padding,
        y,
        text: formattedDate,
        maxWidth: width - padding * 2,
        fontFamily: `${pv ? 500 : 450} 13px Inter`,
        fillStyle: pv ? getColor(themeV4Colors.brand['500']) : getColor(textColor),
        height,
      })

      return {
        x: xOffset,
        y: yOffset,
      }
    }
  },

  async handleClick(ctx) {
    const { row, column, makeCellEditable, getCellPosition, mousePosition, value, selected } = ctx
    if (!selected) return false
    const bound = getCellPosition(column, row.rowMeta.rowIndex!)
    const padding = 8

    const canvasContext = defaultOffscreen2DContext

    const dateFormat = parseProp(column?.columnObj?.meta)?.date_format ?? 'YYYY-MM-DD'
    let text = ''

    if (value) {
      // Stored value is Gregorian ISO — parse with the default format, then
      // format with the column format (mirrors render()). Parsing with a Jalali
      // dateFormat here yields an invalid date, so the click area is never
      // computed and the cell can't be opened by mouse.
      const date = parseStoredDate(value, defaultDateFormat)
      if (date.isValid()) {
        text = date.format(dateFormat)
      } else {
        const parsedDate = parseFlexibleDate(value)
        if (parsedDate) {
          text = parsedDate.format(dateFormat)
        }
      }
    } else {
      text = dateFormat
      canvasContext.font = '450 13px Inter'
    }

    if (text) {
      canvasContext.font = '450 13px Inter'
      const textWidth = canvasContext.measureText(text).width

      const clickableArea = {
        x: bound.x + padding,
        y: bound.y,
        width: Math.min(textWidth, bound.width - padding * 2),
        height: 33,
      }

      if (isBoxHovered(clickableArea, mousePosition)) {
        makeCellEditable(row, column)
        return true
      }
    }

    return false
  },
  async handleKeyDown(ctx) {
    const { e, row, column, makeCellEditable } = ctx
    if (column.readonly || column.columnObj?.readonly) return false
    if (e.key.length === 1) {
      makeCellEditable(row, column)
      return true
    }

    return false
  },
}
