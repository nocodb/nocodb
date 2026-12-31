/** sRGB channels, 0–255. */
export type Rgb = [number, number, number]

type Oklch = [l: number, c: number, h: number]

export const hexToRgbTuple = (hex: string): Rgb => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb

const rgbTupleToHex = (rgb: Rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`

const wcagLuminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255

    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as Rgb

  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG 2 contrast ratio, 1–21. */
export const wcagRatio = (a: string, b: string) => {
  const la = wcagLuminance(hexToRgbTuple(a))
  const lb = wcagLuminance(hexToRgbTuple(b))

  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

const apcaLuminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((v) => (v / 255) ** 2.4) as Rgb
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b

  return y > 0.022 ? y : y + (0.022 - y) ** 1.414
}

/**
 * APCA lightness contrast (0.1.9 constants), as an absolute Lc of 0 to ~108. Argument order matters.
 * WCAG 2 overrates dark text on mid-tones; this is what catches it.
 */
export const apcaContrast = (text: string, background: string) => {
  const t = apcaLuminance(hexToRgbTuple(text))
  const b = apcaLuminance(hexToRgbTuple(background))
  if (Math.abs(b - t) < 0.0005) return 0

  const contrast = b > t ? (b ** 0.56 - t ** 0.57) * 1.14 : (t ** 0.62 - b ** 0.65) * 1.14

  return contrast < 0.1 ? 0 : (contrast - 0.027) * 100
}

const hexToOklch = (hex: string): Oklch => {
  const [r, g, b] = hexToRgbTuple(hex).map((v) => {
    const c = v / 255

    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as Rgb
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const okA = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const okB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s

  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(okA, okB), Math.atan2(okB, okA)]
}

const oklchToLinear = ([lightness, chroma, hue]: Oklch): Rgb => {
  const a = chroma * Math.cos(hue)
  const b = chroma * Math.sin(hue)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

const inGamut = (color: Oklch) => oklchToLinear(color).every((v) => v > -0.0005 && v < 1.0005)

/** Same lightness and hue, with only as much chroma as sRGB can show. */
const oklchToHex = ([l, c, h]: Oklch) => {
  let chroma = c

  if (!inGamut([l, c, h])) {
    let lo = 0
    let hi = c
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2
      if (inGamut([l, mid, h])) lo = mid
      else hi = mid
    }
    chroma = lo
  }

  return rgbTupleToHex(
    oklchToLinear([l, chroma, h]).map((v) => {
      const c = Math.min(1, Math.max(0, v))

      return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055))
    }) as Rgb,
  )
}

/**
 * The colour nearest `hex` along OKLCH lightness that satisfies `passes`, with how far it moved (OKLab distance).
 * `passes` must hold at the `towards` end and stay true from the first passing lightness on.
 */
export const shiftLightnessUntil = (hex: string, towards: 0 | 1, passes: (hex: string) => boolean) => {
  if (passes(hex)) return { hex, distance: 0 }

  const [l, c, h] = hexToOklch(hex)
  let failing = l
  let passing: number = towards
  for (let i = 0; i < 12; i++) {
    const mid = (failing + passing) / 2
    if (passes(oklchToHex([mid, c, h]))) passing = mid
    else failing = mid
  }

  const shifted = oklchToHex([passing, c, h])
  const [l2, c2, h2] = hexToOklch(shifted)

  return {
    hex: shifted,
    distance: Math.hypot(l2 - l, c2 * Math.cos(h2) - c * Math.cos(h), c2 * Math.sin(h2) - c * Math.sin(h)),
  }
}
