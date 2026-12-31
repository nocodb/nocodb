import type { Hand, Outfit, Part, Pose, Shape, Stance, Sub } from './rig'
import { INK, bind, faceShapes, idle, isFinger, mix, rest, toPath } from './rig'
import type { Accessory } from './wardrobe'
import { dressedShapes, extraOf } from './wardrobe'

const SVG_NS = 'http://www.w3.org/2000/svg'

/** No legs: he always stands behind something. */
const VISIBLE_PARTS: Part[] = ['tail', 'armR', 'armL', 'torso', 'head']

const FRAME_MS = 30

/** How far a pose moves towards its target each frame. */
const EASE = 0.2

/** His left arm down behind a counter; the right one is its mirror. The paws are the counter's to draw, over its edge. */
const COUNTER_ARM = {
  sleeved: 'M800 1390C768 1450 746 1510 750 1572C752 1610 760 1645 770 1670L944 1670C940 1610 936 1540 930 1440Z',
  bare: 'M1080 1100C900 1130 748 1360 746 1540C748 1596 756 1640 768 1670L944 1670L1000 1300Z',
  spots: 'M766 1536C798 1526 814 1546 808 1576M856 1548C892 1540 912 1562 904 1596C876 1606 856 1588 856 1548Z',
}

export interface LeopardState {
  outfit: Outfit
  wear: Accessory[]
  pose: Partial<Pose>
  stance?: Stance
}

interface PosedShape {
  elements: SVGElement[]
  subs: { deform: ReturnType<typeof bind>; out: Float32Array; closed: boolean }[]
}

const isClosed = (sub: Sub) => sub[0] === sub[sub.length - 2] && sub[1] === sub[sub.length - 1]

function append(parent: Element, name: string, attrs: Record<string, string | number> = {}) {
  const el = document.createElementNS(SVG_NS, name)
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value))
  parent.append(el)
  return el
}

function posedPath(part: Part, sub: Sub, pose: Pose, closed: boolean) {
  return toPath(bind(part, sub)(pose, new Float32Array(sub.length)), closed)
}

/** Draws the leopard into an `<svg>` and keeps him moving until `stop()`. */
export function createLeopard(svg: SVGSVGElement, state: LeopardState, { isStill = false } = {}) {
  const current: Pose = { ...rest }
  const startedAt = performance.now()

  let shapes: PosedShape[] = []
  let face: SVGElement
  let hand: Hand = 'point'
  let drawnAs = ''
  let gaze = { x: 0, y: 0 }
  let talkUntil = 0
  let lastFrame = 0
  let frameId = 0

  function addShapes(group: SVGElement, part: Part, list: Shape[], fingerHand?: Hand) {
    const ink = fingerHand
      ? append(group, 'g', { 'fill': '#010101', 'stroke': '#010101', 'stroke-width': INK, 'stroke-linejoin': 'round' })
      : null
    const colour = append(group, 'g', { 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })

    for (const shape of list) {
      const isInkedAlone = !!shape.own || (!!fingerHand && isFinger(part, fingerHand, shape))
      const elements: SVGElement[] = []

      if (ink && !shape.bare && !isInkedAlone) elements.push(append(ink, 'path'))

      if (shape.line) {
        elements.push(append(colour, 'path', { 'fill': 'none', 'stroke': shape.fill, 'stroke-width': shape.line }))
      } else {
        if (isInkedAlone) {
          elements.push(append(colour, 'path', { 'fill': '#010101', 'stroke': '#010101', 'stroke-width': INK }))
        }
        elements.push(append(colour, 'path', isInkedAlone ? { fill: shape.fill } : { fill: shape.fill, stroke: shape.fill }))
      }

      shapes.push({
        elements,
        subs: shape.subs.map((sub) => ({
          deform: bind(part, sub),
          out: new Float32Array(sub.length),
          closed: !shape.line || isClosed(sub),
        })),
      })
    }
  }

  function addCounterArm(side: 'left' | 'right') {
    const group = append(svg, 'g', {
      'transform': side === 'left' ? 'translate(62 0)' : 'translate(2538 0) scale(-1 1)',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    })

    append(group, 'path', {
      'd': state.outfit === 'vest' ? COUNTER_ARM.bare : COUNTER_ARM.sleeved,
      'fill': '#DCD9CF',
      'stroke': '#010101',
      'stroke-width': 22,
    })
    append(group, 'path', { 'd': COUNTER_ARM.spots, 'fill': 'none', 'stroke': '#77745E', 'stroke-width': 24 })
  }

  function draw() {
    svg.replaceChildren()
    shapes = []

    const extras = state.wear.map(extraOf)

    for (const part of VISIBLE_PARTS) {
      if (state.stance && part === 'armL') {
        addCounterArm('left')
        if (state.stance === 'down') addCounterArm('right')
        continue
      }
      if (state.stance === 'down' && part === 'armR') continue

      const group = append(svg, 'g')
      // Behind his back, so it doesn't read as another arm.
      if (state.stance && part === 'tail') group.setAttribute('transform', 'translate(150 -30)')
      addShapes(group, part, dressedShapes(part, hand, state.outfit, state.stance), hand)
      if (part === 'head') face = append(group, 'g', { 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
    }

    for (const extra of extras) addShapes(append(svg, 'g'), extra.on, extra.shapes)
  }

  function drawFace(pose: Pose) {
    face.replaceChildren()
    for (const shape of faceShapes(pose)) {
      const path = shape.subs.map((sub) => posedPath('head', sub, pose, !shape.line)).join('')
      append(
        face,
        'path',
        shape.line
          ? { 'd': path, 'fill': 'none', 'stroke': shape.fill, 'stroke-width': shape.line }
          : { d: path, fill: shape.fill },
      )
    }
  }

  function easeTowards(target: Pose) {
    for (const key of Object.keys(rest) as (keyof Pose)[]) {
      const from = current[key]
      const to = target[key]
      const next = typeof from === 'number' && typeof to === 'number' ? from + (to - from) * (isStill ? 1 : EASE) : to
      Object.assign(current, { [key]: next })
    }
  }

  function frame(now: number) {
    frameId = requestAnimationFrame(frame)
    if (now - lastFrame < FRAME_MS) return
    lastFrame = now

    const seconds = (now - startedAt) / 1000
    const target: Pose = { ...rest, ...state.pose }
    target.lookX += gaze.x
    target.lookY += gaze.y
    target.turn += gaze.x * 0.55
    target.nod += gaze.y * 0.4
    if (talkUntil > now && !isStill) target.mouth = 0.25 + 0.35 * Math.abs(Math.sin(seconds * 11))

    easeTowards(target)

    const pose = mix(current, isStill ? {} : idle(seconds % 30))
    const look = [pose.handR, state.outfit, state.stance, ...state.wear].join()
    if (look !== drawnAs) {
      drawnAs = look
      hand = pose.handR
      draw()
    }

    for (const { elements, subs } of shapes) {
      const path = subs.map((sub) => toPath(sub.deform(pose, sub.out), sub.closed)).join('')
      for (const el of elements) el.setAttribute('d', path)
    }

    drawFace(pose)
  }

  frameId = requestAnimationFrame(frame)

  return {
    /** Follow the pointer with his eyes and head; x and y are -1..1. */
    look(x: number, y: number) {
      gaze = { x, y }
    },
    talk(ms: number) {
      talkUntil = performance.now() + ms
    },
    stop() {
      cancelAnimationFrame(frameId)
    },
  }
}
