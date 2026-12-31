// The leopard's clothes and accessories, ported from marketing/nc-marketing-videos/src/mascot/cast.ts.
/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck: tuple maths under noUncheckedIndexedAccess would need a `!` on every read.
import { curve, ellipse, parsePath, shapesOf } from './rig'
import type { Hand, Outfit, Part, Shape, Stance, Sub } from './rig'

const own = (fill: string, ...subs: Sub[]): Shape => ({ fill, subs, own: true })
const flat = (fill: string, ...subs: Sub[]): Shape => ({ fill, subs, bare: true })
const line = (fill: string, w: number, p: string): Shape => ({ fill, subs: parsePath(p), line: w, bare: true })
const BRAND = '#3366FF'
const BRAND_DARK = '#2347C9'
const RED = '#D9584A'
const WHITE = '#FEFEFE'
const KNIT = '#F2F0EA'
const dye = (fill: string, stance?: Stance) => shapesOf('torso', 'point', 'tee', stance).map((s) => (s.line ? s : { ...s, fill }))
/** The knit and the pocket were drawn for the standing shirt; the counter one is slimmer. */
const slim = (shapes: Shape[]): Shape[] =>
  shapes.map((s) => ({ ...s, subs: s.subs.map((sub) => sub.map((v, i) => (i % 2 ? v : 1295 + (v - 1270) * 0.86))) }))
const torsoFor = (o: Outfit, stance?: Stance): Shape[] => {
  const fitted = (...shapes: Shape[]) => (stance ? slim(shapes) : shapes)
  if (o === 'hoodie')
    return [
      ...dye(BRAND, stance),
      ...fitted(
        flat(
          BRAND_DARK,
          ...parsePath(
            'M905 1655 C1020 1735 1150 1775 1270 1778 C1400 1778 1530 1740 1640 1668 L1650 1700 C1540 1775 1400 1812 1270 1812 C1140 1812 1010 1765 895 1690Z',
          ),
        ),
        own('#2B57DE', ...parsePath('M1075 1545 L1465 1545 L1530 1700 C1360 1765 1170 1762 1010 1700Z')),
        line(WHITE, 15, 'M1225 1262 L1218 1420 M1392 1262 L1400 1420'),
      ),
    ]
  if (o === 'jumper')
    return [
      ...dye(RED, stance),
      ...fitted(
        ...[1345, 1650].map((y) =>
          line(
            WHITE,
            24,
            `M925 ${y} L985 ${y - 34} L1045 ${y} L1105 ${y - 34} L1165 ${y} L1225 ${y - 34} L1285 ${y} L1345 ${
              y - 34
            } L1405 ${y} L1465 ${y - 34} L1525 ${y} L1585 ${y - 34}`,
          ),
        ),
        ...[1080, 1270, 1460].map((x) =>
          line(WHITE, 17, `M${x} 1425 L${x} 1565 M${x - 61} 1460 L${x + 61} 1530 M${x - 61} 1530 L${x + 61} 1460`),
        ),
      ),
    ]
  return shapesOf('torso', 'point', o, stance)
}
/** Every shape of a part, back to front, in an outfit. */
export const dressedShapes = (part: Part, hand: Hand, outfit: Outfit, stance?: Stance): Shape[] =>
  part === 'torso' ? torsoFor(outfit, stance) : shapesOf(part, hand)

interface Extra {
  on: 'head' | 'torso'
  behind?: boolean
  shapes: Shape[]
}
export const ACCESSORIES = {
  'beanie': {
    on: 'head',
    shapes: [
      own(
        BRAND,
        curve([
          [1100, 640],
          [1130, 500],
          [1230, 420],
          [1330, 410],
          [1440, 440],
          [1520, 530],
          [1530, 650],
          [1310, 612],
        ]),
      ),
      line(BRAND_DARK, 16, 'M1220 440 L1205 600 M1320 415 L1316 595 M1420 440 L1428 602'),
      own(KNIT, ellipse(1325, 392, 62)),
      own(
        BRAND_DARK,
        curve([
          [1085, 622],
          [1310, 570],
          [1535, 628],
          [1552, 690],
          [1520, 726],
          [1310, 676],
          [1105, 718],
          [1068, 672],
        ]),
      ),
    ],
  },
  'headphones': {
    on: 'head',
    shapes: [
      line('#010101', 74, 'M968 850 C925 510 1140 485 1315 485 C1490 485 1705 510 1662 870'),
      line('#3A4060', 34, 'M968 850 C925 510 1140 485 1315 485 C1490 485 1705 510 1662 870'),
      own(BRAND, ellipse(962, 880, 72, 112, 4)),
      own(BRAND, ellipse(1668, 890, 72, 112, -4)),
      flat('#7C9BFF', ellipse(940, 866, 20, 60, 4), ellipse(1690, 876, 20, 60, -4)),
    ],
  },
  'glasses': {
    on: 'head',
    shapes: [
      line(
        '#2B2F45',
        24,
        'M1080 860 C1080 740 1262 740 1262 860 C1262 980 1080 980 1080 860 M1368 895 C1368 775 1550 775 1550 895 C1550 1015 1368 1015 1368 895 M1262 856 C1290 832 1340 838 1368 872 M1080 850 L1000 826 M1550 890 L1622 872',
      ),
    ],
  },
  'flower': {
    on: 'head',
    shapes: [
      ...[0, 72, 144, 216, 288].map((a) =>
        own('#FF9DB0', ellipse(1066 + Math.cos((a * Math.PI) / 180) * 52, 612 + Math.sin((a * Math.PI) / 180) * 52, 46, 34, a)),
      ),
      own('#FFD66B', ellipse(1066, 612, 34)),
    ],
  },
  'scarf': {
    on: 'torso',
    shapes: [
      own('#2F9E8F', ...parsePath('M1420 1250 L1540 1235 L1590 1560 L1455 1580Z')),
      flat(KNIT, ...parsePath('M1447 1420 L1567 1403 L1575 1450 L1454 1468Z')),
      own(
        '#2F9E8F',
        curve([
          [1062, 1130],
          [1180, 1212],
          [1315, 1236],
          [1470, 1205],
          [1580, 1112],
          [1628, 1160],
          [1600, 1240],
          [1480, 1310],
          [1315, 1335],
          [1160, 1312],
          [1045, 1240],
          [1020, 1170],
        ]),
      ),
      flat(KNIT, ...parsePath('M1165 1215 L1215 1232 L1196 1312 L1140 1296Z M1400 1236 L1452 1222 L1476 1302 L1422 1318Z')),
    ],
  },
  'bow-tie': {
    on: 'torso',
    shapes: [
      own(
        RED,
        curve([
          [1310, 1290],
          [1200, 1225],
          [1165, 1290],
          [1200, 1362],
        ]),
      ),
      own(
        RED,
        curve([
          [1310, 1290],
          [1420, 1225],
          [1455, 1290],
          [1420, 1362],
        ]),
      ),
      own('#B8443A', ellipse(1310, 1292, 36, 42)),
    ],
  },
} satisfies Record<string, Extra>
export type Accessory = keyof typeof ACCESSORIES
export const extraOf = (a: Accessory): Extra => ACCESSORIES[a]
