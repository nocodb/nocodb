export type PopupSide = 'top' | 'bottom' | 'left' | 'right'

export type PopupPlacement =
  | PopupSide
  | 'topLeft'
  | 'topRight'
  | 'topCenter'
  | 'bottomLeft'
  | 'bottomRight'
  | 'bottomCenter'
  | 'leftTop'
  | 'leftBottom'
  | 'rightTop'
  | 'rightBottom'

export interface PopupAlign {
  offset?: [number, number]
  targetOffset?: [number, number]
  overflow?: { adjustX?: boolean | number; adjustY?: boolean | number }
}

interface Rect {
  left: number
  top: number
  width: number
  height: number
}

interface Size {
  width: number
  height: number
}

const VIEWPORT_GAP = 4

const opposite: Record<PopupSide, PopupSide> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }

type Edge = 'start' | 'center' | 'end'

const parsePlacement = (placement: PopupPlacement): [PopupSide, Edge] => {
  const [, side, edge] = placement.match(/^(top|bottom|left|right)(\w*)$/) ?? []

  return [
    (side ?? 'bottom') as PopupSide,
    !edge || edge === 'Center' ? 'center' : edge === 'Left' || edge === 'Top' ? 'start' : 'end',
  ]
}

const toPlacement = (side: PopupSide, edge: Edge) => {
  if (edge === 'center') return side

  const isVertical = side === 'top' || side === 'bottom'
  const name = isVertical ? (edge === 'start' ? 'Left' : 'Right') : edge === 'start' ? 'Top' : 'Bottom'

  return `${side}${name}` as PopupPlacement
}

/** Position on one axis, before the offset. `side` is set on the axis the popup opens along. */
const place = (start: number, length: number, size: number, pos: 'before' | 'after' | Edge) => {
  if (pos === 'before') return start - size
  if (pos === 'after') return start + length
  if (pos === 'start') return start
  if (pos === 'end') return start + length - size
  return start + (length - size) / 2
}

const overflowOf = (value: number, size: number, viewport: number) => Math.max(0, -value) + Math.max(0, value + size - viewport)

/** Puts a popup next to its trigger, flips it where it doesn't fit, then keeps it inside the viewport. */
export const computePopupPosition = (
  target: Rect,
  popup: Size,
  viewport: Size,
  placement: PopupPlacement,
  { offset, targetOffset = [0, 0], overflow }: PopupAlign = {},
) => {
  const [side, edge] = parsePlacement(placement)
  const isVertical = side === 'top' || side === 'bottom'
  const gap = side === 'top' || side === 'left' ? -4 : 4
  const [offsetX, offsetY] = offset ?? (isVertical ? [0, gap] : [gap, 0])

  const axis = (
    start: number,
    length: number,
    size: number,
    limit: number,
    shift: number,
    pos: 'before' | 'after' | Edge,
    canAdjust: boolean,
  ) => {
    const flips = { before: 'after', after: 'before', start: 'end', end: 'start', center: 'center' } as const
    let value = place(start, length, size, pos) + shift
    let flipped = false

    if (!canAdjust) return { value, flipped }

    const current = overflowOf(value, size, limit)

    if (current > 0) {
      const other = place(start, length, size, flips[pos]) - shift
      if (pos !== 'center' && overflowOf(other, size, limit) < current) {
        value = other
        flipped = true
      }
    }

    const max = limit - size - VIEWPORT_GAP

    // Only a popup that sticks out is moved; one that merely touches the edge stays aligned to its trigger
    if (value + size > limit) value = max
    if (value < 0) value = Math.max(0, Math.min(VIEWPORT_GAP, limit - size))

    return { value, flipped }
  }

  const along = side === 'top' || side === 'left' ? 'before' : 'after'

  const x = axis(
    target.left,
    target.width,
    popup.width,
    viewport.width,
    offsetX - targetOffset[0],
    isVertical ? edge : along,
    !!(overflow?.adjustX ?? true),
  )
  const y = axis(
    target.top,
    target.height,
    popup.height,
    viewport.height,
    offsetY - targetOffset[1],
    isVertical ? along : edge,
    !!(overflow?.adjustY ?? true),
  )

  const main = isVertical ? y : x
  const cross = isVertical ? x : y
  const flippedEdge: Edge = !cross.flipped || edge === 'center' ? edge : edge === 'start' ? 'end' : 'start'

  return {
    left: Math.round(x.value),
    top: Math.round(y.value),
    placement: toPlacement(main.flipped ? opposite[side] : side, flippedEdge),
  }
}
