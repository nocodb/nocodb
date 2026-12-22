// Holiday snowfall on one canvas: soft round flakes and a few crystals, pushed
// aside by the pointer and blown by its horizontal movement. The canvas never
// takes events; the listeners are passive ones on window.
// Kept in step with marketing/nc-website/lib/snowfall.ts.

interface Flake {
  alpha: number
  crystal: boolean
  /** Displacement from the pointer, eased back to 0. */
  ox: number
  oy: number
  phase: number
  rot: number
  size: number
  speed: number
  spin: number
  sway: number
  swayFreq: number
  vx: number
  vy: number
  x: number
  y: number
  /** 0.35 (far) to 1 (near): size, speed and opacity. */
  z: number
}

export interface SnowOptions {
  isDark: () => boolean
}

const PUSH_RADIUS = 100
const PUFF_RADIUS = 140
const SPRITE = 64

function sprite(draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = SPRITE
  canvas.height = SPRITE
  const ctx = canvas.getContext('2d')
  if (ctx) {
    draw(ctx)
  }
  return canvas
}

function softSprite(dark: boolean) {
  return sprite((ctx) => {
    const c = SPRITE / 2
    const core = ctx.createRadialGradient(c, c, 0, c, c, c * 0.62)
    if (dark) {
      core.addColorStop(0, 'rgba(255, 255, 255, 1)')
      core.addColorStop(0.45, 'rgba(255, 255, 255, 0.85)')
      core.addColorStop(1, 'rgba(255, 255, 255, 0)')
    } else {
      // White shading to a faint cool edge, so it reads on white as snow.
      core.addColorStop(0, 'rgba(248, 250, 253, 1)')
      core.addColorStop(0.4, 'rgba(222, 230, 242, 0.95)')
      core.addColorStop(0.75, 'rgba(168, 186, 212, 0.4)')
      core.addColorStop(1, 'rgba(168, 186, 212, 0)')
    }
    ctx.fillStyle = core
    ctx.fillRect(0, 0, SPRITE, SPRITE)
  })
}

function crystalSprite(dark: boolean) {
  return sprite((ctx) => {
    const c = SPRITE / 2
    const arm = c - 6
    ctx.translate(c, c)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)'
    ctx.lineWidth = 2.6
    ctx.lineCap = 'round'
    ctx.shadowColor = dark ? 'rgba(255, 255, 255, 0.45)' : 'rgba(70, 94, 130, 0.55)'
    ctx.shadowBlur = 3
    for (let i = 0; i < 6; i += 1) {
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(0, -arm)
      for (const [at, len] of [
        [0.45, 8],
        [0.72, 6],
      ]) {
        ctx.moveTo(0, -arm * at)
        ctx.lineTo(-len * 0.87, -arm * at - len * 0.5)
        ctx.moveTo(0, -arm * at)
        ctx.lineTo(len * 0.87, -arm * at - len * 0.5)
      }
      ctx.stroke()
      ctx.rotate(Math.PI / 3)
    }
  })
}

function moveFlake(
  f: Flake,
  dt: number,
  wind: number,
  mx: number,
  my: number,
  spring: number,
  damp: number,
  w: number,
  h: number,
) {
  f.phase += dt * f.swayFreq
  f.y += f.speed * dt
  f.x += (Math.sin(f.phase) * f.sway + wind * f.z) * dt
  f.rot += f.spin * dt

  const dx = f.x + f.ox - mx
  const dy = f.y + f.oy - my
  const d2 = dx * dx + dy * dy
  if (d2 < PUSH_RADIUS * PUSH_RADIUS && d2 > 0.01) {
    const d = Math.sqrt(d2)
    const force = (1 - d / PUSH_RADIUS) * 900 * dt
    f.vx += (dx / d) * force
    f.vy += (dy / d) * force
  }
  f.vx = (f.vx - f.ox * spring) * damp
  f.vy = (f.vy - f.oy * spring) * damp
  f.ox += f.vx * dt
  f.oy += f.vy * dt

  if (f.y > h + 24) {
    f.y = -24
    f.x = Math.random() * w
  }
  if (f.x < -24) {
    f.x += w + 48
  } else if (f.x > w + 24) {
    f.x -= w + 48
  }
}

export function startSnow(canvas: HTMLCanvasElement, { isDark }: SnowOptions): () => void {
  const ctx = canvas.getContext('2d')
  const still = window.matchMedia('(prefers-reduced-motion: reduce)')
  if (!ctx) {
    return () => undefined
  }

  let w = 0
  let h = 0
  let dpr = 1
  let dark = isDark()
  let soft = softSprite(dark)
  let crystal = crystalSprite(dark)
  let raf = 0
  let last = 0
  let frame = 0
  let mx = -1e4
  let my = -1e4
  let lastX: number | null = null
  let wind = 0
  let windTarget = 0

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    w = window.innerWidth
    h = window.innerHeight
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  resize()

  const count = Math.max(40, Math.min(60, Math.round((w * h) / 26_000)))
  const flakes: Flake[] = []
  for (let i = 0; i < count; i += 1) {
    const z = 0.35 + Math.random() * 0.65
    const isCrystal = i % 7 === 0
    flakes.push({
      x: Math.random() * w,
      y: Math.random() * h,
      z,
      size: isCrystal ? 9 + z * 9 : 3 + z * 7,
      speed: 14 + z * 40,
      alpha: isCrystal ? 0.5 + z * 0.4 : 0.3 + z * 0.55,
      phase: Math.random() * Math.PI * 2,
      swayFreq: 0.4 + Math.random() * 0.6,
      sway: 6 + z * 14,
      crystal: isCrystal,
      rot: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.6,
      ox: 0,
      oy: 0,
      vx: 0,
      vy: 0,
    })
  }

  // About 30 fps: smooth enough for snow, and a quarter of the work on 120 Hz screens.
  const step = (now: number) => {
    if (now - last < 33) {
      raf = requestAnimationFrame(step)
      return
    }
    const dt = Math.min((now - last) / 1000, 0.05)
    last = now
    frame += 1
    if (frame % 30 === 0 && isDark() !== dark) {
      dark = !dark
      soft = softSprite(dark)
      crystal = crystalSprite(dark)
    }

    wind += (windTarget - wind) * Math.min(1, dt * 2)
    windTarget *= 1 - Math.min(1, dt * 1.5)
    const spring = 8 * dt
    const damp = 1 - Math.min(1, dt * 4)

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)

    for (const f of flakes) {
      moveFlake(f, dt, wind, mx, my, spring, damp, w, h)

      const px = (f.x + f.ox) * dpr
      const py = (f.y + f.oy) * dpr
      const s = f.size * dpr
      ctx.globalAlpha = f.alpha
      if (f.crystal) {
        const cos = Math.cos(f.rot)
        const sin = Math.sin(f.rot)
        ctx.setTransform(cos, sin, -sin, cos, px, py)
        ctx.drawImage(crystal, -s / 2, -s / 2, s, s)
        ctx.setTransform(1, 0, 0, 1, 0, 0)
      } else {
        ctx.drawImage(soft, px - s, py - s, s * 2, s * 2)
      }
    }
    raf = requestAnimationFrame(step)
  }

  const run = () => {
    if (raf || document.hidden || still.matches) {
      return
    }
    last = performance.now()
    raf = requestAnimationFrame(step)
  }
  const pause = () => {
    cancelAnimationFrame(raf)
    raf = 0
  }

  const onVisibility = () => (document.hidden ? pause() : run())
  const onMotion = () => {
    if (still.matches) {
      pause()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    } else {
      run()
    }
  }
  const onMove = (e: PointerEvent) => {
    if (lastX !== null) {
      windTarget = Math.max(-70, Math.min(70, windTarget + (e.clientX - lastX) * 0.8))
    }
    lastX = e.clientX
    mx = e.clientX
    my = e.clientY
  }
  const onLeave = () => {
    mx = -1e4
    my = -1e4
    lastX = null
  }
  const onDown = (e: PointerEvent) => {
    for (const f of flakes) {
      const dx = f.x + f.ox - e.clientX
      const dy = f.y + f.oy - e.clientY
      const d = Math.sqrt(dx * dx + dy * dy)
      if (d < PUFF_RADIUS && d > 0.1) {
        const force = (1 - d / PUFF_RADIUS) * 260
        f.vx += (dx / d) * force
        f.vy += (dy / d) * force
      }
    }
  }
  const onUp = (e: PointerEvent) => {
    // A finger lifts off: stop repelling from where it was.
    if (e.pointerType !== 'mouse') {
      onLeave()
    }
  }

  const passive = { passive: true } as const
  window.addEventListener('resize', resize, passive)
  window.addEventListener('pointermove', onMove, passive)
  window.addEventListener('pointerdown', onDown, passive)
  window.addEventListener('pointerup', onUp, passive)
  document.documentElement.addEventListener('pointerleave', onLeave, passive)
  document.addEventListener('visibilitychange', onVisibility)
  still.addEventListener('change', onMotion)
  run()

  return () => {
    pause()
    window.removeEventListener('resize', resize)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerdown', onDown)
    window.removeEventListener('pointerup', onUp)
    document.documentElement.removeEventListener('pointerleave', onLeave)
    document.removeEventListener('visibilitychange', onVisibility)
    still.removeEventListener('change', onMotion)
  }
}
