import { enumColors as enumColor } from 'nocodb-sdk'
import tinycolor from 'tinycolor2'
import { ref } from 'vue'
import { apcaContrast, shiftLightnessUntil, wcagRatio } from './contrastUtils'
export { enumColors as enumColor } from 'nocodb-sdk'

/** The surface a dark-mode chip sits on, and the separation the deep row has to keep from it. */
const DARK_CHIP_SURFACE = '#171717'
const DEEP_TILE_MIN_CONTRAST = 1.5

export const COLORBLIND_PALETTE_META_KEY = 'colorblind_palette'

// Paul Tol's "muted" scheme: nine hues that stay apart under the common colour-vision deficiencies, plus grey.
const COLORBLIND_SAFE_COLORS = [
  '#332288',
  '#88ccee',
  '#44aa99',
  '#882255',
  '#cc6677',
  '#999933',
  '#ddcc77',
  '#117733',
  '#aa4499',
  '#dddddd',
]

const colorblindColorMap = new Map<string, string>(
  [...enumColor.light, ...enumColor.dark].map((color, i) => [
    color.toLowerCase(),
    COLORBLIND_SAFE_COLORS[i % COLORBLIND_SAFE_COLORS.length]!,
  ]),
)

/** Synced from the signed-in user's preference in `useGlobal`. */
export const isColorblindPaletteOn = ref(false)

const colorblindDarkCache = new Map<string, string>()

/** Default palette colours show as their colourblind-safe counterpart when the user has that on; custom colours pass through. */
export const toDisplayOptionColor = <T extends string | null | undefined>(color: T, isDark = false): T => {
  if (!color || !isColorblindPaletteOn.value) return color

  const swapped = colorblindColorMap.get(color.toLowerCase())
  if (!swapped) return color
  if (!isDark) return swapped as T

  // Dark chips need the tile to separate from the surface; Tol's indigo sits under that floor.
  let lifted = colorblindDarkCache.get(swapped)
  if (!lifted) {
    let tile = tinycolor(swapped)
    while (tinycolor.readability(tile, DARK_CHIP_SURFACE) < DEEP_TILE_MIN_CONTRAST) tile = tile.lighten(2)
    lifted = tile.toHexString()
    colorblindDarkCache.set(swapped, lifted)
  }

  return lifted as T
}

export const theme = {
  light: ['#ffdce5', '#fee2d5', '#ffeab6', '#d1f7c4', '#ede2fe', '#eee', '#cfdffe', '#d0f1fd', '#c2f5e8', '#ffdaf6'],
  dark: [
    '#f82b6099',
    '#ff6f2c99',
    '#fcb40099',
    '#20c93399',
    '#8b46ff99',
    '#666',
    '#2d7ff999',
    '#18bfff99',
    '#20d9d299',
    '#ff08c299',
  ],
}

export const themeColors = {
  'background': '#FFFFFF',
  'surface': '#FFFFFF',
  'primary': '#4351e8',
  'primary-selected': 'var(--color-brand-50)',
  'primary-selected-sidebar': 'var(--color-brand-50)',
  'hover': '#E1E3E6',
  'scrollbar': '#d7d7d7',
  'scrollbar-hover': '#cbcbcb',
  'border': '#F3F4F6',
  'secondary': '#F2F4F7',
  'secondary-darken-1': '#018786',
  'error': '#B00020',
  'info': '#2196F3',
  'success': '#4CAF50',
  'warning': '#FB8C00',
}

export const themeV2Colors = {
  /** Primary shades */
  'royal-blue': {
    'DEFAULT': '#4351E8',
    '50': '#E7E8FC',
    '100': '#D4D8FA',
    '200': '#B0B6F5',
    '300': '#8C94F1',
    '400': '#6773EC',
    '500': '#4351E8',
    '600': '#1A2BD8',
    '700': '#1421A6',
    '800': '#0E1774',
    '900': '#080D42',
  },

  /** Accent shades */
  'pink': {
    '50': '#fdf2f8',
    '100': '#fce7f3',
    '200': '#fbcfe8',
    '300': '#f9a8d4',
    '400': '#f472b6',
    '500': '#ec4899',
    '600': '#db2777',
    '700': '#be185d',
    '800': '#9d174d',
    '900': '#831843',
  },
}

export const themeV3Colors = {
  base: {
    white: '#FFFFFF',
    black: '#000000',
  },
  brand: {
    50: '#EBF0FF',
    100: '#D6E0FF',
    200: '#ADC2FF',
    300: '#85A3FF',
    400: '#5C85FF',
    500: '#3366FF',
    600: '#2952CC',
    700: '#1F3D99',
    800: '#142966',
    900: '#0A1433',
  },
  gray: {
    10: '#FCFCFC',
    50: '#F9F9FA',
    100: '#F4F4F5',
    200: '#E7E7E9',
    300: '#D5D5D9',
    400: '#9AA2AF',
    500: '#6A7184',
    600: '#4A5268',
    700: '#374151',
    800: '#1F293A',
    900: '#101015',
  },
  red: {
    50: '#FFF2F1',
    100: '#FFDBD9',
    200: '#FFB7B2',
    300: '#FF928C',
    400: '#FF6E65',
    500: '#FF4A3F',
    600: '#E8463C',
    700: '#CB3F36',
    800: '#B23830',
    900: '#7D2721',
  },
  pink: {
    50: '#FFEEFB',
    100: '#FED8F4',
    200: '#FEB0E8',
    300: '#FD89DD',
    400: '#FD61D1',
    500: '#FC3AC6',
    600: '#CA2E9E',
    700: '#972377',
    800: '#65174F',
    900: '#320C28',
  },
  orange: {
    50: '#FFF5EF',
    100: '#FEE6D6',
    200: '#FDCDAD',
    300: '#FCB483',
    400: '#FB9B5A',
    500: '#FA8231',
    600: '#E1752C',
    700: '#C86827',
    800: '#964E1D',
    900: '#4B270F',
  },
  purple: {
    50: '#F3ECFA',
    100: '#E5D4F5',
    200: '#CBA8EB',
    300: '#B17DE1',
    400: '#9751D7',
    500: '#7D26CD',
    600: '#641EA4',
    700: '#4B177B',
    800: '#320F52',
    900: '#190829',
  },
  blue: {
    50: '#EDF9FF',
    100: '#D7F2FF',
    200: '#AFE5FF',
    300: '#86D9FF',
    400: '#5ECCFF',
    500: '#36BFFF',
    600: '#2B99CC',
    700: '#207399',
    800: '#164C66',
    900: '#0B2633',
  },
  yellow: {
    50: '#fffbf2',
    100: '#fff0d1',
    200: '#fee5b0',
    300: '#fdd889',
    400: '#fdcb61',
    500: '#fcbe3a',
    600: '#ca982e',
    700: '#977223',
    800: '#654c17',
    900: '#32260c',
  },
  maroon: {
    50: '#FFF0F7',
    100: '#FFCFE6',
    200: '#FFABD2',
    300: '#EC7DB1',
    400: '#D45892',
    500: '#B33771',
    600: '#9D255D',
    700: '#801044',
    800: '#690735',
    900: '#42001F',
  },
  // Built on the mean lightness/saturation profile of the other ramps at hue 178,
  // so it behaves like a native family rather than a bolted-on one. Fills the only
  // gap in the hue wheel — the picker previously had nothing between green and blue.
  teal: {
    50: '#E2FCFB',
    100: '#CAF8F7',
    200: '#A4F4F1',
    300: '#7DECE8',
    400: '#57E5E0',
    500: '#2FDFD9',
    600: '#2EB0AB',
    700: '#258783',
    800: '#195F5D',
    900: '#0C2F2E',
  },
  green: {
    50: '#ECFFF2',
    100: '#D4F7E0',
    200: '#A9EFC1',
    300: '#7DE6A3',
    400: '#52DE84',
    500: '#27D665',
    600: '#1FAB51',
    700: '#17803D',
    800: '#105628',
    900: '#082B14',
  },
}

type ThemeV3ColorKeys = Exclude<keyof typeof themeV3Colors, 'base'>
type Shade = keyof (typeof themeV3Colors)[ThemeV3ColorKeys]

/**
 * Get a random color from the themeV3Colors
 * @param randomNumber - The random number to use to get the color
 * @param shade - The shade of the color to get
 * @returns The color
 */
export function getThemeV3RandomColor(randomNumber = 1, shade: Shade = 600): string {
  const colorGroups = Object.keys(themeV3Colors).filter((key) => key !== 'base') as ThemeV3ColorKeys[]

  const groupIndex = Math.floor(Math.random() * 1000 * randomNumber) % colorGroups.length
  const colorGroup = colorGroups[groupIndex]!

  const selectedGroup = themeV3Colors[colorGroup]
  return selectedGroup[shade]
}

export const baseThemeColors = [
  themeV2Colors['royal-blue'].DEFAULT,
  '#2D7FF9',
  '#18BFFF',
  '#0C4E65',
  '#EC2CBD',
  '#F82B60',
  '#F57134',
  '#1BAF2C',
  '#8B46FF',
  '#1B51A2',
  '#146C8E',
  '#24716E',
  '#8A2170',
  '#941737',
  '#B94915',
  '#0E4C15',
  '#381475',
  '#333333',
]

export const baseIconColors = ['#36BFFF', '#FA8231', '#FCBE3A', '#27D665', '#6A7184', '#FF4A3F', '#FC3AC6', '#7D26CD']

const designSystem = {
  light: [
    // '#EBF0FF',
    // '#D6E0FF',
    // '#ADC2FF',
    // '#85A3FF',
    // '#5C85FF',
    '#3366FF',
    '#2952CC',
    '#1F3D99',
    '#142966',
    '#0A1433',
    // '#FCFCFC',
    // '#F9F9FA',
    // '#F4F4F5',
    // '#E7E7E9',
    // '#D5D5D9',
    // '#9AA2AF',
    // '#6A7184',
    '#4A5268',
    '#374151',
    '#1F293A',
    '#101015',
    // '#FFF2F1',
    // '#FFDBD9',
    // '#FFB7B2',
    // '#FF928C',
    // '#FF6E65',
    // '#FF4A3F',
    '#E8463C',
    '#CB3F36',
    '#B23830',
    '#7D2721',
    // '#FFEEFB',
    // '#FED8F4',
    // '#FEB0E8',
    // '#FD89DD',
    // '#FD61D1',
    '#FC3AC6',
    '#CA2E9E',
    '#972377',
    '#65174F',
    '#320C28',
    // '#FFF5EF',
    // '#FEE6D6',
    // '#FDCDAD',
    // '#FCB483',
    // '#FB9B5A',
    '#FA8231',
    '#E1752C',
    '#C86827',
    '#964E1D',
    '#4B270F',

    // '#F3ECFA',
    // '#E5D4F5',
    // '#CBA8EB',
    // '#B17DE1',
    // '#9751D7',
    '#7D26CD',
    '#641EA4',
    '#4B177B',
    '#320F52',
    '#190829',

    // '#EDF9FF',
    // '#D7F2FF',
    // '#AFE5FF',
    // '#86D9FF',
    // '#5ECCFF',
    '#36BFFF',
    '#2B99CC',
    '#207399',
    '#164C66',
    '#0B2633',
    // '#fffbf2',
    // '#fff0d1',
    // '#fee5b0',
    // '#fdd889',
    // '#fdcb61',
    // '#fcbe3a',
    '#ca982e',
    '#977223',
    '#654c17',
    '#32260c',
  ],
  dark: [],
}

// convert string into a unique color
export const stringToColor = (input: string, colorArray = designSystem.light) => {
  // Calculate a numeric hash value from the input string
  let hash = 0
  for (let i = 0; i < input.length; i++) {
    hash = input.charCodeAt(i) + ((hash << 5) - hash)
  }

  // Ensure the hash value is within the array length
  const index = Math.abs(hash) % colorArray.length

  // Return the selected color
  return colorArray[index]
}

// Function to convert hex color to RGB
function hexToRGBObject(hexColor: string) {
  // Remove '#' if present in the hexColor
  hexColor = hexColor.replace(/^#/, '')

  // Split the hexColor into red, green, and blue components
  const r = parseInt(hexColor.substring(0, 2), 16)
  const g = parseInt(hexColor.substring(2, 4), 16)
  const b = parseInt(hexColor.substring(4, 6), 16)

  return { r, g, b }
}

export function isColorDark(hexColor: string, threshold = 128) {
  const rgbColor = hexToRGBObject(hexColor)

  const luminance = 0.299 * rgbColor.r + 0.587 * rgbColor.g + 0.114 * rgbColor.b
  return luminance < threshold
}

export function getEnumColorByIndex(i: number, mode: 'light' | 'dark' = 'light') {
  return enumColor[mode][i % enumColor[mode].length]
}

export function hexToRgb(hex: string) {
  const cleaned = hex.replace('#', '')
  const bigint = parseInt(cleaned, 16)
  const r = (bigint >> 16) & 255
  const g = (bigint >> 8) & 255
  const b = bigint & 255
  return `${r}, ${g}, ${b}`
}

export const themeV4Colors = {
  base: { white: '--rgb-color-base-white', black: '--rgb-color-base-black' },
  brand: {
    inverted: '--rgb-nc-bg-brand-inverted',
    20: '--rgb-color-brand-20',
    50: '--rgb-color-brand-50',
    100: '--rgb-color-brand-100',
    200: '--rgb-color-brand-200',
    300: '--rgb-color-brand-300',
    400: '--rgb-color-brand-400',
    500: '--rgb-color-brand-500',
    600: '--rgb-color-brand-600',
    700: '--rgb-color-brand-700',
    800: '--rgb-color-brand-800',
    900: '--rgb-color-brand-900',
  },
  gray: {
    10: '#FCFCFC',
    20: '--rgb-color-gray-20',
    50: '--rgb-color-gray-50',
    100: '--rgb-color-gray-100',
    200: '--rgb-color-gray-200',
    300: '--rgb-color-gray-300',
    400: '--rgb-color-gray-400',
    500: '--rgb-color-gray-500',
    600: '--rgb-color-gray-600',
    700: '--rgb-color-gray-700',
    800: '--rgb-color-gray-800',
    900: '--rgb-color-gray-900',
  },
  red: {
    20: '--rgb-color-red-20',
    50: '--rgb-color-red-50',
    100: '--rgb-color-red-100',
    200: '--rgb-color-red-200',
    300: '--rgb-color-red-300',
    400: '--rgb-color-red-400',
    500: '--rgb-color-red-500',
    600: '--rgb-color-red-600',
    700: '--rgb-color-red-700',
    800: '--rgb-color-red-800',
    900: '--rgb-color-red-900',
  },
  pink: {
    20: '--rgb-color-pink-20',
    50: '--rgb-color-pink-50',
    100: '--rgb-color-pink-100',
    200: '--rgb-color-pink-200',
    300: '--rgb-color-pink-300',
    400: '--rgb-color-pink-400',
    500: '--rgb-color-pink-500',
    600: '--rgb-color-pink-600',
    700: '--rgb-color-pink-700',
    800: '--rgb-color-pink-800',
    900: '--rgb-color-pink-900',
  },
  orange: {
    20: '--rgb-color-orange-20',
    50: '--rgb-color-orange-50',
    100: '--rgb-color-orange-100',
    200: '--rgb-color-orange-200',
    300: '--rgb-color-orange-300',
    400: '--rgb-color-orange-400',
    500: '--rgb-color-orange-500',
    600: '--rgb-color-orange-600',
    700: '--rgb-color-orange-700',
    800: '--rgb-color-orange-800',
    900: '--rgb-color-orange-900',
  },
  purple: {
    20: '--rgb-color-purple-20',
    50: '--rgb-color-purple-50',
    100: '--rgb-color-purple-100',
    200: '--rgb-color-purple-200',
    300: '--rgb-color-purple-300',
    400: '--rgb-color-purple-400',
    500: '--rgb-color-purple-500',
    600: '--rgb-color-purple-600',
    700: '--rgb-color-purple-700',
    800: '--rgb-color-purple-800',
    900: '--rgb-color-purple-900',
  },
  blue: {
    20: '--rgb-color-blue-20',
    50: '--rgb-color-blue-50',
    100: '--rgb-color-blue-100',
    200: '--rgb-color-blue-200',
    300: '--rgb-color-blue-300',
    400: '--rgb-color-blue-400',
    500: '--rgb-color-blue-500',
    600: '--rgb-color-blue-600',
    700: '--rgb-color-blue-700',
    800: '--rgb-color-blue-800',
    900: '--rgb-color-blue-900',
  },
  yellow: {
    20: '--rgb-color-yellow-20',
    50: '--rgb-color-yellow-50',
    100: '--rgb-color-yellow-100',
    200: '--rgb-color-yellow-200',
    300: '--rgb-color-yellow-300',
    400: '--rgb-color-yellow-400',
    500: '--rgb-color-yellow-500',
    600: '--rgb-color-yellow-600',
    700: '--rgb-color-yellow-700',
    800: '--rgb-color-yellow-800',
    900: '--rgb-color-yellow-900',
  },
  maroon: {
    20: '--rgb-color-maroon-20',
    50: '--rgb-color-maroon-50',
    100: '--rgb-color-maroon-100',
    200: '--rgb-color-maroon-200',
    300: '--rgb-color-maroon-300',
    400: '--rgb-color-maroon-400',
    500: '--rgb-color-maroon-500',
    600: '--rgb-color-maroon-600',
    700: '--rgb-color-maroon-700',
    800: '--rgb-color-maroon-800',
    900: '--rgb-color-maroon-900',
  },
  green: {
    20: '--rgb-color-green-20',
    50: '--rgb-color-green-50',
    100: '--rgb-color-green-100',
    200: '--rgb-color-green-200',
    300: '--rgb-color-green-300',
    400: '--rgb-color-green-400',
    500: '--rgb-color-green-500',
    600: '--rgb-color-green-600',
    700: '--rgb-color-green-700',
    800: '--rgb-color-green-800',
    900: '--rgb-color-green-900',
  },
}

/** Tinted identity tile derived from a brand swatch — a glyph on a tinted surface. */
export interface IconTileTint {
  /** Tile background — the swatch hue at ~94% lightness. */
  bg: string
  /** Tile border — one step deeper than the background. */
  border: string
  /** Glyph tone — the swatch darkened (and slightly desaturated) ~15%. */
  glyph: string
}

/**
 * Derive an identity tile tint from a swatch colour:
 * bg ≈ 92–94% lightness of the swatch hue, border one step deeper,
 * glyph the swatch darkened ~15% (e.g. sky → #E5F4FC / #C9E8F7 / #2E9FD6).
 *
 * With `isDark`, the pastel flips to a deep tinted surface (same hue,
 * desaturated and compressed to ~16% lightness — mirroring `getAdaptiveTint`'s
 * dark treatment) with the glyph lightened instead of darkened, so the tile
 * sits above a dark card (#1d1d1f) instead of glowing on it. Callers derive
 * the tint inside a computed over `useTheme().isDark` to stay theme-reactive.
 */
export function getIconTileTint(color: string, isDark = false): IconTileTint {
  const hsl = tinycolor(color).toHsl()

  if (isDark) {
    return {
      bg: tinycolor({ h: hsl.h, s: hsl.s * 0.45, l: 0.16 }).toHexString(),
      border: tinycolor({ h: hsl.h, s: hsl.s * 0.45, l: 0.24 }).toHexString(),
      glyph: tinycolor(color).lighten(10).desaturate(10).toHexString(),
    }
  }

  return {
    bg: tinycolor({ h: hsl.h, s: hsl.s, l: 0.94 }).toHexString(),
    border: tinycolor({ h: hsl.h, s: hsl.s, l: 0.88 }).toHexString(),
    glyph: tinycolor(color).darken(15).desaturate(15).toHexString(),
  }
}

/**
 * Hue families offered in the "Default colours" grid, in spectrum order.
 *
 * `maroon` is not offered: its 500 sits 15° from pink's, so the two columns read as
 * one colour twice. It stays in `themeV3Colors` for its ~175 existing usages. Teal
 * takes the slot — nothing else in the palette lands within 21° of it.
 */
export const DEFAULT_PALETTE_HUES = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'] as const

/** Ramp stops for the three light rows: wash, tint, vivid. 500 is peak chroma in every ramp. */
const DEFAULT_PALETTE_TONES = ['100', '300', '500'] as const

/**
 * The "Default colours" swatch grid — one row per tier, one column per hue.
 *
 * The full 50–900 ramps offered 90 swatches resolving to far fewer colours anyone
 * can tell apart: adjacent shades sit ΔE2000 0–4 apart, and in dark mode all 90
 * collapsed into 15 groups. Four tiers keep every swatch distinct.
 *
 * The vivid row is deliberately NOT levelled by luminance. A luminance-levelled row
 * has to drag yellow down to an olive and green to a forest to match how dark a
 * saturated blue is — the row goes level and every colour in it goes dull. Chroma is
 * what the row has in common; brightness is not, and shouldn't be: vivid luminance
 * runs 0.10 (purple) to 0.58 (yellow), and that spread is the point.
 *
 * Colours no longer offered still render wherever they were already saved — the
 * picker routes an unrecognised value to its Custom colours tab.
 */
export const chipPaletteColors: string[][] = [
  ...DEFAULT_PALETTE_TONES.map((tone) => DEFAULT_PALETTE_HUES.map((hue) => themeV3Colors[hue][tone])),
  // Deep row: as low as each ramp goes while the tile still separates from the dark
  // surface. A flat 800 sinks gray and purple to 1.13:1 there — a chip you cannot see.
  DEFAULT_PALETTE_HUES.map((hue) => {
    const stops = Object.values(themeV3Colors[hue]) as string[]
    const legible = stops.filter((hex) => tinycolor.readability(hex, DARK_CHIP_SURFACE) >= DEEP_TILE_MIN_CONTRAST)

    return legible[legible.length - 1] ?? stops[stops.length - 1]
  }),
]

/** Hue order of the untrimmed grid — as it shipped, with teal slotted beside green. */
const FULL_PALETTE_HUES = ['gray', 'red', 'green', 'teal', 'yellow', 'orange', 'pink', 'maroon', 'purple', 'blue'] as const

/**
 * Every stop of every ramp — one row per hue, 50 through 900.
 *
 * Still the right set wherever a swatch becomes a foreground (a checkbox tick, a
 * rating star, a Colour cell's value): those paint on a normal surface, where all
 * ten shades stay distinct. `chipPaletteColors` is for swatches that become chips.
 */
export const fullPaletteColors: string[][] = FULL_PALETTE_HUES.map((hue) =>
  // gray carries an extra ultra-light 10 step — drop it so every row is 10 cells
  (Object.values(themeV3Colors[hue]) as string[]).slice(hue === 'gray' ? 1 : 0),
)

/** HSV chroma — how colourful, independent of how light. */
const chromaOf = (color: tinycolor.Instance) => {
  const { s, v } = color.toHsv()

  return s * v
}

export const getAdaptiveTint = (
  color: string,
  opts?: {
    isDarkMode?: boolean
    saturationMod?: number
    brightnessMod?: number
    shade?: number // darker
    tint?: number // lighter
  },
) => {
  const { isDarkMode, shade = 0, tint = 0 } = opts || {}

  const { saturationMod = 0, brightnessMod = 0 } = opts || {}

  const base = tinycolor(color)
  const hsv = base.toHsv()

  const isGray = hsv.s < 0.01
  let s = hsv.s
  let v = hsv.v

  //
  // --- STEP 1: ORIGINAL BASE LOGIC (unchanged for light mode) ---
  //
  if (!isDarkMode) {
    // LIGHT MODE — keep exactly your original behavior (no extra dark/light here)
    const safeS = isGray ? 0 : Math.min(100, 5 + saturationMod)
    const safeV = Math.min(100, (isGray ? 97 : 100) + brightnessMod)
    s = safeS
    v = safeV
  } else {
    //
    // 🌙 DARK MODE — softer, not too dark
    //

    // Reduce saturation (avoid neon). Target ~40–55%
    s = isGray ? 0 : hsv.s * 0.45

    // Deep darkness curve — compress v to ~0.08–0.14
    v = hsv.v * 0.25 + 0.06 + brightnessMod * 0.005

    // Hard clamp for reliable ultra-dark look
    v = Math.max(0.08, Math.min(0.14, v))

    // gentle shade/tint
    if (shade) v = Math.max(0.06, v - shade * 0.004)
    if (tint) v = Math.min(0.16, v + tint * 0.004)
  }

  return tinycolor({ h: hsv.h, s, v }).toHexString()
}

const CHIP_LIGHT_INK = '#ffffff'
const CHIP_DARK_INK = '#0b0b0e'

/** Every chip label clears both: WCAG 2 AA for text, and APCA's minimum for label text. */
const CHIP_MIN_RATIO = 4.5
const CHIP_MIN_LC = 60

/** What a hue-tinted dark label has to clear before it is preferred over plain near-black. */
const TINTED_INK_MIN_RATIO = 7
const TINTED_INK_MIN_LC = 75

const isLegibleChip = (ink: string, bg: string) => apcaContrast(ink, bg) >= CHIP_MIN_LC && wcagRatio(ink, bg) >= CHIP_MIN_RATIO

/** Dark label for a light chip: the chip's own hue, as light as stays comfortable to read, else near-black. */
const tintedDarkInk = (bg: string): string => {
  const { h, s, l: bgL } = tinycolor(bg).toHsl()
  const baseS = Math.min(s * 0.9, 0.62)
  const minL = 0.05
  const inkAt = (satScale: number, l: number) => tinycolor({ h, s: baseS * satScale, l }).toHexString()
  const isComfortable = (ink: string) => apcaContrast(ink, bg) >= TINTED_INK_MIN_LC && wcagRatio(ink, bg) >= TINTED_INK_MIN_RATIO

  for (const satScale of [1, 0.7, 0.45, 0.2, 0]) {
    let best = inkAt(satScale, minL)
    if (!isComfortable(best)) continue

    let lo = minL
    let hi = bgL
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2
      const candidate = inkAt(satScale, mid)
      if (isComfortable(candidate)) {
        best = candidate
        lo = mid
      } else {
        hi = mid
      }
    }

    return best
  }

  return CHIP_DARK_INK
}

/** On a near tie, darken: white labels land around Lc 75, dark ones only just clear 60. */
const DARKEN_PREFERENCE = 1.1

/**
 * Some mid-tones are legible with neither white nor near-black. Those are drawn darker under white text or
 * lighter under dark text, whichever moves the swatch less. Display only: the saved colour never changes.
 */
const legibleChip = (color: string) => {
  const darkened = shiftLightnessUntil(color, 0, (bg) => isLegibleChip(CHIP_LIGHT_INK, bg))
  const lightened = shiftLightnessUntil(color, 1, (bg) => isLegibleChip(CHIP_DARK_INK, bg))

  if (darkened.distance <= lightened.distance * DARKEN_PREFERENCE) return { bg: darkened.hex, ink: CHIP_LIGHT_INK }

  return { bg: lightened.hex, ink: tintedDarkInk(lightened.hex) }
}

/**
 * A colour inverts in dark mode when it is light AND washed out — i.e. a pastel.
 * Luminance alone is the wrong test: a vivid yellow is lighter than a pastel purple
 * and still has to carry through, the way a bright swatch does in any dark UI.
 */
const CHIP_INVERT_LUMINANCE = 0.24
const CHIP_INVERT_CHROMA = 0.55

/**
 * An inverted chip is the dark surface lifted with a little white, carrying only a
 * trace of its hue — roughly a 6–10% white overlay. The colour does not stay in the
 * background; it moves into the label. Tinting the background with the hue instead
 * produced a muddy tile that read as a disabled chip.
 *
 * These are the luminances the lift lands on, solved rather than set as a lightness
 * so the rows stay level across hues. The gap between them is wide on purpose: at a
 * narrower one the two pastel rows landed within ΔE 1.3 of each other for four hues
 * and read as a single row. Depth normalises over `CHIP_PASTEL_SPAN`, not over the
 * whole 0–1 range — normalising over the latter meant the wash target was only
 * reachable at a luminance no real colour has, so the row settled mid-range.
 */
const CHIP_LIFT_TARGET = { tint: 0.075, wash: 0.022 }
const CHIP_LIFT_HUE_STRENGTH = 0.22

/** Luminance range the pastel tiers actually occupy — what the lift depth normalises over. */
const CHIP_PASTEL_SPAN = 0.68

/**
 * The label on a lifted chip is the option's own colour at full strength, lightened
 * only until it is legible — the least-light value that clears it is also the most
 * colourful, and the label is the one place the colour still lives.
 */
const CHIP_SOLID_INK_SATURATION = 0.8

interface SelectChipColors {
  bg: string
  ink: string
  /** Dark mode turned a pastel into a dark tile, so `ink` carries the option's colour. */
  inverted: boolean
}

const chipCache = new Map<string, SelectChipColors>()

/** Bisect HSL lightness for the lowest value satisfying a predicate monotonic in l. */
const solveLightness = (predicate: (l: number) => boolean, lo: number, hi: number) => {
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2

    if (predicate(mid)) hi = mid
    else lo = mid
  }

  return hi
}

const liftedChipSurface = (color: tinycolor.Instance) => {
  const { h, s } = color.toHsl()
  // A near-grey swatch lifts to a grey tile. Our gray ramp carries hue 224, so applying
  // the tint regardless turns it blue-violet.
  const tileS = s < 0.05 ? 0 : CHIP_LIFT_HUE_STRENGTH
  const depth = Math.min(1, (color.getLuminance() - CHIP_INVERT_LUMINANCE) / CHIP_PASTEL_SPAN)
  const target = CHIP_LIFT_TARGET.tint - (CHIP_LIFT_TARGET.tint - CHIP_LIFT_TARGET.wash) * depth
  const l = solveLightness((mid) => tinycolor({ h, s: tileS, l: mid }).getLuminance() >= target, 0.02, 0.5)

  return tinycolor({ h, s: tileS, l }).toHexString()
}

const solidChipInk = (color: tinycolor.Instance, background: string) => {
  const { h, s } = color.toHsl()
  const inkS = s < 0.05 ? 0 : Math.max(s, CHIP_SOLID_INK_SATURATION)
  const l = solveLightness((mid) => isLegibleChip(tinycolor({ h, s: inkS, l: mid }).toHexString(), background), 0.2, 0.95)

  return tinycolor({ h, s: inkS, l }).toHexString()
}

/**
 * Background and label for a coloured option chip, resolved together.
 *
 * Three cases, and they have to be decided in one place because the label rule
 * depends on which one the background took:
 *
 *  - light mode — the swatch is the chip, nudged only where no label is legible on it
 *  - dark, vivid or deep — same, so the chip is identical in both themes
 *  - dark, pastel — the surface lifted with white, the colour moved into the label
 */
export const getSelectChipColors = (color: string, isDark: boolean): SelectChipColors => {
  color = toDisplayOptionColor(color, isDark)

  const cacheKey = `${color}|${isDark ? 'd' : 'l'}`

  const cached = chipCache.get(cacheKey)
  if (cached) return cached

  const parsed = tinycolor(color)
  const inverts = isDark && parsed.getLuminance() >= CHIP_INVERT_LUMINANCE && chromaOf(parsed) < CHIP_INVERT_CHROMA
  let resolved: SelectChipColors

  if (inverts) {
    const bg = liftedChipSurface(parsed)
    resolved = { bg, ink: solidChipInk(parsed, bg), inverted: true }
  } else {
    resolved = { ...legibleChip(parsed.toHexString()), inverted: false }
  }

  // Custom option colours are unbounded — drop the cache rather than grow forever.
  if (chipCache.size > 2000) chipCache.clear()

  chipCache.set(cacheKey, resolved)

  return resolved
}

export const getOppositeColorOfBackground = (
  background?: string,
  preferredText?: string,
  fallbackColors: string[] = ['#1f293a', '#101015', '#ffffff'],
) => {
  const bg = background || '#cccccc'
  const txt = preferredText || '#ffffff'

  // If preferred text color is readable on this background
  if (tinycolor.isReadable(bg, txt, { level: 'AA', size: 'large' })) {
    return tinycolor(txt).toHex8String()
  }

  // Else choose best fallback between white & black
  const fallback = tinycolor.mostReadable(bg, fallbackColors)

  return fallback.toHex8String()
}
