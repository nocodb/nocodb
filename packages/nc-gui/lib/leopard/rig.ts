// The snow leopard's rig, ported from marketing/nc-marketing-videos/src/mascot: pure maths, no Vue and no DOM.
// Coordinates are the drawing's own artboard: x right, y down, about 2000 units across. L / R are the viewer's.
/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck: tuple maths under noUncheckedIndexedAccess would need a `!` on every read.
import art from './art.json'

export type Eyes = 'open' | 'happy'
export type Hand = 'point' | 'open'
export type Outfit = 'tee' | 'red-tee' | 'vest' | 'hoodie' | 'jumper'
/** Leaning on a counter: both arms down on it, or the right one up and waving. */
export type Stance = 'down' | 'wave'
export interface Pose {
  /** Hips, in artboard units. The feet stay planted. */ hipX: number
  hipY: number
  /** Degrees; positive leans to the viewer's right. */ lean: number
  /** 0..1, chest rise. */ breath: number
  headTilt: number
  headX: number
  headY: number
  /** -1..1: face turns left / right, and up / down. */ turn: number
  nod: number
  /** Degrees; positive raises the arm. */ armL: number
  elbowL: number
  armR: number
  elbowR: number
  handR: Hand
  outfit: Outfit
  /** Degrees at the root, and extra bend spread along the tail. */ tail: number
  tailCurl: number
  /** Degrees, positive folds the ear outwards. */ earL: number
  earR: number
  /** -1..1 */ lookX: number
  lookY: number
  /** 0 open .. 1 shut */ blink: number
  eyes: Eyes
  /** 0 the drawn smile .. 1 wide open */ mouth: number
  /** Degrees; positive raises the brows' outer ends, units for lift. */ browLift: number
  /** 0..1: inner brows up and, with the mouth shut, the corners down (fur finish). */ worry: number
  /** Build, as fractions added to 1: head size, body width, limb size, eye size. */ headSize: number
  girth: number
  limbs: number
  eyeSize: number
}
export const rest: Pose = {
  hipX: 0,
  hipY: 0,
  lean: 0,
  breath: 0,
  headTilt: 0,
  headX: 0,
  headY: 0,
  turn: 0,
  nod: 0,
  armL: 0,
  elbowL: 0,
  armR: 0,
  elbowR: 0,
  handR: 'point',
  outfit: 'tee',
  tail: 0,
  tailCurl: 0,
  earL: 0,
  earR: 0,
  lookX: 0,
  lookY: 0,
  blink: 0,
  eyes: 'open',
  mouth: 0,
  browLift: 0,
  worry: 0,
  headSize: 0,
  girth: 0,
  limbs: 0,
  eyeSize: 0,
}

/** Drawn back to front. */
export const PARTS = ['tail', 'armR', 'armL', 'torso', 'head'] as const
export type Part = (typeof PARTS)[number]
/** Where each part turns, for animators and for the exported kit. */
/** An absolute SVG path (M L C Q Z) as the rig's cubics. */
export const parsePath = (path: string): Sub[] => {
  const out: Sub[] = []
  let cur: Sub = []
  let x = 0
  let y = 0
  const line = (a: number, b: number) => {
    cur.push(x + (a - x) / 3, y + (b - y) / 3, x + ((a - x) * 2) / 3, y + ((b - y) * 2) / 3, a, b)
    x = a
    y = b
  }
  for (const m of path.matchAll(/([MLCQZ])([^MLCQZ]*)/g)) {
    const n = (m[2].match(/-?[\d.]+/g) ?? []).map(Number)
    if (m[1] === 'M') {
      cur = [n[0], n[1]]
      out.push(cur)
      ;[x, y] = n
      for (let i = 2; i < n.length; i += 2) line(n[i], n[i + 1])
    } else if (m[1] === 'L') for (let i = 0; i < n.length; i += 2) line(n[i], n[i + 1])
    else if (m[1] === 'C')
      for (let i = 0; i < n.length; i += 6) {
        cur.push(...n.slice(i, i + 6))
        x = n[i + 4]
        y = n[i + 5]
      }
    else if (m[1] === 'Q')
      for (let i = 0; i < n.length; i += 4) {
        const [a, b, e, f] = n.slice(i, i + 4)
        cur.push(x + ((a - x) * 2) / 3, y + ((b - y) * 2) / 3, e + ((a - e) * 2) / 3, f + ((b - f) * 2) / 3, e, f)
        x = e
        y = f
      }
    else if (x !== cur[0] || y !== cur[1]) line(cur[0], cur[1])
  }
  return out
}
export const PIVOTS: Record<Part, [number, number]> = {
  tail: [930, 1890],
  armR: [1665, 1205],
  armL: [845, 1410],
  torso: [1270, 1750],
  head: [1310, 1180],
}
export const INK = 46 // stroke width behind the fills: 23 units of line show outside each shape
const SHADE = '#B3AAAC'
const SPOT_DARK = '#625B4F'
const WHITE = '#FEFEFE'
const YELLOW = '#FFEF88'
const RED = '#DB9985'

/** A closed or open path as absolute cubics: x0,y0, then c1x,c1y,c2x,c2y,x,y per segment. */
export type Sub = number[]
export interface Shape {
  fill: string
  subs: Sub[]
  /** Stroke instead of fill. */ line?: number
  /** No ink around it. */ bare?: boolean
  /** Inked on its own, so it shows a line where it meets its neighbours. */ own?: boolean
  /** Layer name, for the exported kit. */ name?: string
}

/** A smooth curve through points (Catmull-Rom). */
export const curve = (pts: [number, number][], closed = true): Sub => {
  const n = pts.length
  const at = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))])
  const out = [...pts[0]] as number[]
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    out.push(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1])
  }
  return out
}
export const ellipse = (cx: number, cy: number, rx: number, ry = rx, deg = 0): Sub => {
  const t = (deg * Math.PI) / 180
  return curve(
    Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2
      const x = Math.cos(a) * rx
      const y = Math.sin(a) * ry
      return [cx + x * Math.cos(t) - y * Math.sin(t), cy + x * Math.sin(t) + y * Math.cos(t)] as [number, number]
    }),
  )
}
const blob = (fill: string, ...subs: Sub[]): Shape => ({ fill, subs })
const bare = (fill: string, ...subs: Sub[]): Shape => ({ fill, subs, bare: true })

const drawn = art as unknown as Record<string, { id: number; fill: string; subs: Sub[] }[]>
// What the flat drawing hides, painted in under the drawn shapes.
const hidden: Record<Part, Shape[]> = {
  tail: [
    blob(
      SHADE,
      curve([
        [612, 1340],
        [640, 1470],
        [664, 1600],
        [700, 1735],
        [765, 1850],
        [850, 1925],
        [960, 1960],
        [1010, 1880],
        [950, 1800],
        [872, 1715],
        [815, 1610],
        [790, 1480],
        [775, 1330],
        [700, 1290],
      ]),
    ),
    bare(
      SPOT_DARK,
      curve([
        [672, 1540],
        [735, 1500],
        [772, 1545],
        [780, 1625],
        [722, 1650],
        [690, 1620],
      ]),
    ),
    bare(
      SHADE,
      curve([
        [706, 1560],
        [735, 1540],
        [748, 1575],
        [745, 1612],
        [722, 1615],
      ]),
    ),
  ],
  armR: [blob(SHADE, ellipse(1665, 1205, 124))],
  armL: [blob(SHADE, ellipse(850, 1412, 84))],
  torso: [
    blob(
      YELLOW,
      curve([
        [1075, 1150],
        [1120, 1060],
        [1310, 1010],
        [1500, 1040],
        [1622, 1092],
        [1580, 1240],
        [1310, 1290],
        [1130, 1230],
      ]),
    ),
  ],
  head: [],
}
const POINTING_HAND = new Set([14, 33, 48, 54]) // white shapes of the drawn right hand
const openHand: Shape[] = [
  blob(WHITE, ellipse(1800, 912, 36, 66, -34)),
  blob(WHITE, ellipse(1872, 848, 38, 76, -8)),
  blob(WHITE, ellipse(1960, 846, 38, 76, 16)),
  blob(WHITE, ellipse(2030, 906, 36, 68, 42)),
  blob(WHITE, ellipse(1905, 985, 118, 104, -38)),
  // one white shape over the finger roots, so ink only shows between the fingers
  bare(WHITE, ellipse(1905, 962, 104, 88, -30)),
  bare('#CDC5D2', ellipse(1902, 990, 56, 42, -20)),
  bare('#CDC5D2', ellipse(1806, 902, 17, 24, -34)),
  bare('#CDC5D2', ellipse(1874, 836, 18, 26, -8)),
  bare('#CDC5D2', ellipse(1956, 834, 18, 26, 16)),
  bare('#CDC5D2', ellipse(2022, 898, 17, 24, 42)),
]
/** The red fishing vest from the webhook scene, over bare fur. */
const vest = (): Shape[] => {
  const poly = (p: string) => parsePath(p)
  return [
    blob(
      WHITE,
      ...poly('M1080 1130 L960 1290 L905 1430 L885 1690 C1100 1800 1450 1800 1655 1690 L1615 1440 L1615 1110 L1310 1010Z'),
    ),
    bare('#CDC5D2', ...poly('M1215 1400 L1250 1400 L1235 1775 L1200 1775Z M1365 1400 L1330 1400 L1350 1775 L1385 1775Z')),
    {
      fill: RED,
      own: true,
      subs: poly(
        'M1080 1130 C1000 1190 925 1300 905 1430 L862 1680 C960 1760 1080 1800 1195 1805 L1218 1400 C1205 1300 1150 1210 1080 1130Z',
      ),
    },
    {
      fill: RED,
      own: true,
      subs: poly(
        'M1600 1090 C1640 1190 1650 1330 1612 1440 L1682 1680 C1600 1760 1500 1800 1392 1805 L1366 1400 C1385 1300 1470 1200 1600 1090Z',
      ),
    },
    { fill: RED, own: true, subs: poly('M930 1500 C1000 1470 1070 1480 1130 1520 L1105 1705 C1040 1700 970 1690 912 1655Z') },
    {
      fill: RED,
      own: true,
      subs: poly('M930 1500 C1000 1470 1070 1480 1130 1520 C1090 1580 1050 1600 1000 1612 C965 1580 945 1545 930 1500Z'),
    },
    { fill: RED, own: true, subs: poly('M1450 1520 C1510 1480 1580 1470 1640 1500 L1660 1655 C1600 1690 1540 1700 1480 1705Z') },
    {
      fill: RED,
      own: true,
      subs: poly('M1450 1520 C1510 1480 1580 1470 1640 1500 C1630 1545 1610 1580 1580 1612 C1530 1600 1490 1580 1450 1520Z'),
    },
  ]
}
/** Open-hand fingers overlap, so each one is inked on its own instead of with the rest of the part. */
export const isFinger = (part: Part, hand: Hand, s: Shape) =>
  !!s.own || (part === 'armR' && hand === 'open' && !s.bare && s.fill === WHITE)
/** The drawn shirt has one arm out and one up, so arms resting on a counter need their own shoulders. */
const counterShirt = (stance: Stance): Shape[] => {
  const left =
    'M1291 1080 L1137 1096 C1051 1112 960 1168 906 1262 C867 1330 842 1400 829 1474 C870 1502 918 1518 968 1522 L982 1462 C975 1540 959 1616 942 1690'
  const right =
    stance === 'wave'
      ? 'C1000 1790 1150 1820 1300 1820 C1450 1820 1580 1770 1663 1684 C1648 1600 1622 1500 1609 1376 L1624 1431 C1680 1400 1725 1360 1756 1323 L1622 1085 L1310 1080Z'
      : 'C1042 1790 1171 1820 1300 1820 C1429 1820 1558 1790 1658 1690 C1641 1616 1625 1540 1618 1462 L1632 1522 C1682 1518 1730 1502 1771 1474 C1758 1400 1733 1330 1694 1262 C1640 1168 1549 1112 1463 1096 L1309 1080Z'
  const creases = stance === 'wave' ? 'M968 1518 L987 1392' : 'M968 1518 L987 1392 M1632 1518 L1613 1392'
  return [
    { fill: '#FFEF88', subs: parsePath(`${left} ${right}`) },
    { fill: '#010101', line: 20, bare: true, subs: parsePath(creases) },
  ]
}
/** The shapes of a part, back to front, before posing. */
export const shapesOf = (part: Part, hand: Hand = 'point', outfit: Outfit = 'tee', stance?: Stance): Shape[] => {
  if (part === 'torso' && outfit === 'vest') return vest()
  if (part === 'torso' && outfit === 'red-tee')
    return shapesOf('torso', hand, 'tee', stance).map((s) => (s.line ? s : { ...s, fill: RED }))
  if (part === 'torso' && stance) return counterShirt(stance)
  const own: Shape[] = drawn[part].map((s) => ({ fill: s.fill, subs: s.subs }))
  if (part === 'armR' && hand === 'open')
    return [
      ...hidden.armR,
      ...drawn.armR.filter((s) => !POINTING_HAND.has(s.id)).map((s) => ({ fill: s.fill, subs: s.subs })),
      ...openHand,
    ]
  return [...hidden[part], ...own]
}

// ---------------------------------------------------------------------------------------------------------
// Posing
const rad = Math.PI / 180
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const smooth = (v: number, a: number, b: number) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

// Bones that bend smoothly. Each point is bound to its nearest place on the spine.
export const SPINES: Partial<Record<Part, [number, number][]>> = {
  tail: [
    [930, 1890],
    [800, 1770],
    [735, 1620],
    [715, 1460],
    [670, 1300],
    [570, 1150],
    [440, 1060],
    [310, 1010],
  ],
  armR: [
    [1665, 1205],
    [1755, 1130],
    [1840, 1030],
    [1960, 880],
  ],
  armL: [
    [850, 1412],
    [765, 1500],
    [690, 1590],
    [600, 1690],
  ],
}
const FINE = 6
const spines = Object.fromEntries(
  Object.entries(SPINES).map(([k, pts]) => {
    const c = curve(pts!, false)
    const xs: number[] = [c[0]]
    const ys: number[] = [c[1]]
    for (let i = 2; i < c.length; i += 6) {
      const x0 = c[i - 2]
      const y0 = c[i - 1]
      for (let j = 1; j <= FINE; j++) {
        const t = j / FINE
        const a = (1 - t) ** 3
        const b = 3 * t * (1 - t) ** 2
        const d = 3 * t * t * (1 - t)
        const e = t ** 3
        xs.push(a * x0 + b * c[i] + d * c[i + 2] + e * c[i + 4])
        ys.push(a * y0 + b * c[i + 1] + d * c[i + 3] + e * c[i + 5])
      }
    }
    return [k, { xs, ys }]
  }),
) as Partial<Record<Part, { xs: number[]; ys: number[] }>>

/** Extra rotation (radians) at `s` (0 root .. 1 tip) along a bending part. */
const bendAt = (part: Part, s: number, p: Pose) =>
  part === 'tail'
    ? (p.tail + p.tailCurl * s * s) * rad
    : part === 'armR'
    ? -(p.armR + p.elbowR * smooth(s, 0.25, 0.75)) * rad
    : (p.armL + p.elbowL * smooth(s, 0.25, 0.75)) * rad

const HEAD_C = [1315, 870]
/** 0 at the head's edge, 1 in the middle of the face: how much a point slides when the head turns. */
const dome = (x: number, y: number) => Math.sqrt(clamp(1 - ((x - HEAD_C[0]) / 370) ** 2 - ((y - HEAD_C[1]) / 330) ** 2))
const about = (x: number, y: number, cx: number, cy: number, a: number): [number, number] => {
  const c = Math.cos(a)
  const s = Math.sin(a)
  const dx = x - cx
  const dy = y - cy
  return [cx + dx * c - dy * s, cy + dx * s + dy * c]
}
/** Hips, lean and breathing, applied to everything above the feet. */
const body = (x: number, y: number, p: Pose): [number, number] => {
  x = 1270 + (x - 1270) * (1 + p.girth)
  const w = smooth(2150 - y, 0, 480)
  const up = clamp((1760 - y) / 600, 0, 1.4)
  let [a, b] = about(
    x + (x - 1270) * p.breath * 0.012 * clamp(up * 2) * (y > 1180 ? 1 : 0.2),
    y - p.breath * 14 * up,
    1270,
    2150,
    p.lean * rad * w,
  )
  a += p.hipX * w
  b += p.hipY * w
  return [a, b]
}
const headMove = (x: number, y: number, p: Pose, slide: boolean): [number, number] => {
  const eL = smooth(790 - y, 0, 170) * smooth(1200 - x, 0, 70)
  const eR = smooth(820 - y, 0, 170) * smooth(x - 1470, 0, 60)
  if (eL) [x, y] = about(x, y, 1075, 770, -p.earL * rad * eL)
  if (eR) [x, y] = about(x, y, 1560, 800, p.earR * rad * eR)
  if (slide) {
    const h = dome(x, y)
    x += p.turn * 78 * h
    y += p.nod * 60 * h
  }
  ;[x, y] = about(x, y, 1310, 1180, p.headTilt * rad)
  return [1310 + (x - 1310) * (1 + p.headSize) + p.headX, 1200 + (y - 1200) * (1 + p.headSize) + p.headY]
}

export type Deformer = (p: Pose, out: Float32Array, opts?: { flatHead?: boolean }) => Float32Array
/** Binds points (x,y pairs) to a part once; the returned function poses them. `flatHead` skips the faked head turn (3D turns it for real). */
export const bind = (part: Part, pts: ArrayLike<number>): Deformer => {
  const n = pts.length / 2
  const sp = spines[part]
  const seg = new Float32Array(sp ? n : 0)
  if (sp)
    for (let i = 0; i < n; i++) {
      let best = Infinity
      for (let k = 0; k < sp.xs.length - 1; k++) {
        const dx = sp.xs[k + 1] - sp.xs[k]
        const dy = sp.ys[k + 1] - sp.ys[k]
        const t = clamp(((pts[i * 2] - sp.xs[k]) * dx + (pts[i * 2 + 1] - sp.ys[k]) * dy) / (dx * dx + dy * dy))
        const d = (pts[i * 2] - sp.xs[k] - t * dx) ** 2 + (pts[i * 2 + 1] - sp.ys[k] - t * dy) ** 2
        if (d < best) {
          best = d
          seg[i] = k + t
        }
      }
    }
  return (p, out, opts) => {
    let nx: number[] = []
    let ny: number[] = []
    let last = 0
    if (sp) {
      last = sp.xs.length - 1
      nx = [sp.xs[0]]
      ny = [sp.ys[0]]
      for (let k = 0; k < last; k++) {
        const a = bendAt(part, (k + 0.5) / last, p)
        const dx = sp.xs[k + 1] - sp.xs[k]
        const dy = sp.ys[k + 1] - sp.ys[k]
        nx.push(nx[k] + dx * Math.cos(a) - dy * Math.sin(a))
        ny.push(ny[k] + dx * Math.sin(a) + dy * Math.cos(a))
      }
    }
    for (let i = 0; i < n; i++) {
      let x = pts[i * 2]
      let y = pts[i * 2 + 1]
      if (sp) {
        const k = Math.min(last - 1, Math.floor(seg[i]))
        const t = seg[i] - k
        const ox = x - (sp.xs[k] + (sp.xs[k + 1] - sp.xs[k]) * t)
        const oy = y - (sp.ys[k] + (sp.ys[k + 1] - sp.ys[k]) * t)
        const a = bendAt(part, seg[i] / last, p)
        const c = Math.cos(a)
        const s = Math.sin(a)
        const [ax, ay] = PIVOTS[part]
        x = ax + (nx[k] + (nx[k + 1] - nx[k]) * t + ox * c - oy * s - ax) * (1 + p.limbs)
        y = ay + (ny[k] + (ny[k + 1] - ny[k]) * t + ox * s + oy * c - ay) * (1 + p.limbs)
      } else if (part === 'head') [x, y] = headMove(x, y, p, !opts?.flatHead)
      // Limbs ride on the body at their joint, so they do not shear with it.
      if (sp) {
        const [jx, jy] = PIVOTS[part]
        const [bx, by] = body(jx, jy, p)
        ;[x, y] = about(x + bx - jx, y + by - jy, bx, by, p.lean * rad)
      } else if (part === 'head') {
        const [bx, by] = body(1310, 1180, p)
        ;[x, y] = about(x + bx - 1310, y + by - 1180, bx, by, p.lean * rad)
      } else [x, y] = body(x, y, p)
      out[i * 2] = x
      out[i * 2 + 1] = y
    }
    return out
  }
}

/** The face for a pose, in the head's own space (pass it through the head's deformer to place it). */
export const faceShapes = (p: Pose, look: { brow?: string; noBrows?: boolean } = {}): Shape[] => {
  const ex = p.lookX * 20
  const ey = p.lookY * 16
  const out: Shape[] = []
  const move = (s: Sub, dx: number, dy: number, cy = 0, ky = 1, cx = 0, kx = 1) =>
    s.map((v, i) => (i % 2 ? cy + (v - cy) * ky + dy : cx + (v - cx) * kx + dx))
  const big = 1 + p.eyeSize
  for (const [k, cx, cy] of [
    ['eyeL', 1170, 855],
    ['eyeR', 1460, 894],
  ] as const) {
    if (p.eyes === 'happy')
      out.push({
        name: `${k}-happy`,
        fill: '#010101',
        line: 21,
        subs: [
          curve(
            [
              [cx - 38, cy + 14],
              [cx - 18, cy - 14],
              [cx, cy - 20],
              [cx + 18, cy - 14],
              [cx + 38, cy + 14],
            ],
            false,
          ),
        ],
      })
    else if (p.blink > 0.8)
      out.push({
        name: `${k}-shut`,
        fill: '#010101',
        line: 17,
        subs: [
          curve(
            [
              [cx - 34 + ex, cy + 4 + ey],
              [cx + ex, cy + 18 + ey],
              [cx + 34 + ex, cy + 4 + ey],
            ],
            false,
          ),
        ],
      })
    else
      out.push(
        { name: k, fill: '#010101', subs: drawn[k][0].subs.map((s) => move(s, ex, ey, cy, (1 - p.blink) * big, cx, big)) },
        {
          name: `${k}-glint`,
          fill: '#ffffff',
          subs: [ellipse(cx + 6 * big + ex, cy - 13 * big * (1 - p.blink) + ey, 6 * big, 7 * big * (1 - p.blink) + 0.1)],
        },
      )
  }
  if (!look.noBrows)
    out.push(
      ...(['browL', 'browR'] as const).map((k) => ({
        name: k,
        fill: look.brow ?? drawn[k][0].fill,
        subs: drawn[k][0].subs.map((s) => {
          const b = move(s, ex * 0.3, -p.browLift + ey * 0.3)
          if (!p.worry) return b
          let cx = 0
          for (let i = 0; i < b.length; i += 2) cx += b[i] / (b.length / 2)
          return b.map((v, i) => (i % 2 ? v + (k === 'browL' ? -1 : 1) * p.worry * 0.55 * (b[i - 1] - cx) : v))
        }),
      })),
    )
  if (p.mouth > 0.02) {
    const m = p.mouth
    const d = 20 + 92 * m
    out.push({
      name: 'mouth-open-ink',
      fill: '#010101',
      subs: [
        curve([
          [1228, 1000],
          [1312, 984],
          [1400, 1022],
          [1388, 1022 + d * 0.6],
          [1312, 1008 + d],
          [1240, 1000 + d * 0.62],
        ]),
      ],
    })
    out.push({
      name: 'mouth-open',
      fill: '#7a3b35',
      subs: [
        curve([
          [1246, 1012],
          [1312, 1002],
          [1382, 1032],
          [1372, 1022 + d * 0.5],
          [1312, 1008 + d * 0.8],
          [1254, 1004 + d * 0.52],
        ]),
      ],
    })
    if (m > 0.3) out.push({ name: 'tongue', fill: '#DB9985', subs: [ellipse(1314, 1004 + d * 0.64, 40, 17 * m, 8)] })
  }
  out.push({ name: 'nose-and-smile', fill: '#010101', subs: drawn.mouth[0].subs })
  return out
}

// ---------------------------------------------------------------------------------------------------------
/** Always-on life: breathing, tail sway, blinks and ear flicks. Pure function of time in seconds. */
export const idle = (t: number, seed = 0): Partial<Pose> => {
  const beat = (at: number, len: number) => {
    const u = (t - at) / len
    return u > 0 && u < 1 ? Math.sin(u * Math.PI) : 0
  }
  let blink = 0
  let earL = 0
  let earR = 0
  for (let i = 0; i < 12; i++) {
    const at = 1.1 + seed + i * 2.7 + ((i * 37) % 10) / 9
    blink = Math.max(blink, Math.min(1, beat(at, 0.2) * 1.4))
  }
  for (let i = 0; i < 8; i++) {
    const at = 1.9 + seed + i * 3.9
    earL += beat(at, 0.16) * 16 + beat(at + 0.17, 0.14) * 9
    earR += beat(at + 2.2, 0.18) * 14
  }
  return {
    breath: 0.5 - 0.5 * Math.cos(t * 2.1),
    tail: Math.sin(t * 1.5 + seed) * 5,
    tailCurl: Math.sin(t * 1.5 + seed - 0.9) * 26,
    blink,
    earL,
    earR,
    armL: Math.sin(t * 2.1 - 0.6) * 2,
    headTilt: Math.sin(t * 0.9 + seed) * 1.2,
  }
}
/** Named poses to blend between. */
export const poses = {
  point: { armR: 0, lookX: 0.7, lookY: -0.3, turn: 0.3 },
  wave: { handR: 'open', armR: 22, headTilt: -5, mouth: 0.6, eyes: 'open' },
  cheer: { handR: 'open', armR: 26, armL: 62, elbowL: 30, mouth: 1, eyes: 'happy', browLift: 14 },
  think: { armR: -18, headTilt: 7, lookX: -0.7, lookY: -0.9, browLift: 12, turn: -0.4 },
  crouch: { hipY: 150, armL: 24, armR: -24, headY: 20, lookY: -0.4 },
  peek: { headTilt: 6, lookX: 0.4, lookY: 0.8, nod: 0.5, browLift: 10 },
} satisfies Record<string, Partial<Pose>>
/** Adds number fields together and lets later poses choose the hand and eyes. */
export const mix = (...layers: (Partial<Pose> | [Partial<Pose>, number])[]): Pose => {
  const out = { ...rest } as Record<string, unknown>
  for (const l of layers) {
    const [p, w] = Array.isArray(l) ? l : [l, 1]
    for (const [k, v] of Object.entries(p))
      if (typeof v === 'number') out[k] = (out[k] as number) + v * w
      else if (w > 0.5) out[k] = v
  }
  out.blink = clamp(out.blink as number)
  out.mouth = clamp(out.mouth as number)
  return out as Pose
}
export const toPath = (a: ArrayLike<number>, closed = true) => {
  let o = `M${a[0].toFixed(1)} ${a[1].toFixed(1)}`
  for (let i = 2; i < a.length; i += 6)
    o += `C${a[i].toFixed(1)} ${a[i + 1].toFixed(1)} ${a[i + 2].toFixed(1)} ${a[i + 3].toFixed(1)} ${a[i + 4].toFixed(1)} ${a[
      i + 5
    ].toFixed(1)}`
  return closed ? `${o}Z` : o
}
