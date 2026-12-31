import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { __unstable__loadDesignSystem as loadDesignSystem } from '@tailwindcss/node'
import MagicString from 'magic-string'
import type { Plugin } from 'vite'

type DesignSystem = Awaited<ReturnType<typeof loadDesignSystem>>

const THEME = resolve(dirname(fileURLToPath(import.meta.url)), 'css/tailwind.css')
/** `tailwind.css` loads the tokens from here. */
const TOKENS = resolve(dirname(THEME), '../../../nc-ui/src/nc/styles/theme.css')
const APPLY_RE = /@apply\s+([^;{}]+?)\s*(?:;|(?=\}))/g

/** Blanks comments, keeping offsets, so an `@apply` mentioned in one is left alone. */
const maskComments = (code: string) =>
  code.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, (comment) => comment.replace(/[^\n]/g, ' '))

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const escapeClass = (name: string) => name.replace(/[^\w-]/g, '\\$&').replace(/^(-?)(\d)/, '$1\\3$2 ')

/** Turns `.hover\:flex:hover { … }` into `&:hover { … }`, or bare declarations when there is no variant. */
export function toNestedScss(css: string, utility: string) {
  const nested = css
    // Registered once by tailwind.css.
    .replace(/@property [^{]+\{[^}]*\}\s*/g, '')
    .replace(new RegExp(`\\.${escapeRe(escapeClass(utility))}(?![\\w-])`, 'g'), '&')
    // Vue doesn't look for `:deep()` inside `:is()`.
    .replace(/:is\((& > \*)\)/g, '$1')
    .trim()

  const plain = /^& \{([\s\S]*)\}$/.exec(nested)

  return plain ? plain[1]!.trim() : nested
}

export async function createApplyExpander() {
  const design: DesignSystem = await loadDesignSystem(readFileSync(THEME, 'utf8'), { base: dirname(THEME) })
  const cache = new Map<string, string | null>()

  const expand = (utility: string) => {
    if (!cache.has(utility)) {
      const [css] = design.candidatesToCss([utility])
      cache.set(utility, css ? toNestedScss(css, utility) : null)
    }

    return cache.get(utility)!
  }

  return (code: string, id: string) => {
    const output = new MagicString(code)

    for (const match of maskComments(code).matchAll(APPLY_RE)) {
      const utilities = [...new Set(match[1]!.split(/\s+/))]
      const unknown = utilities.filter((utility) => expand(utility) === null)
      if (unknown.length) throw new Error(`Unknown utility in @apply: ${unknown.join(', ')}\n  ${id}\n  ${match[0]}`)

      const css = design
        .getClassOrder(utilities)
        .sort(([, a], [, b]) => (a === b ? 0 : (a ?? 0n) < (b ?? 0n) ? -1 : 1))
        .map(([utility]) => expand(utility))

      output.overwrite(match.index, match.index + match[0].length, css.join('\n'))
    }

    return output
  }
}

/** Sass loads `@use`d files itself, so an `@apply` in one would reach the browser unexpanded. */
export function assertNoApplyInPartials(code: string, id: string) {
  for (const [, path] of maskComments(code).matchAll(/@(?:use|forward|import)\s+['"](\.[^'"]+)['"]/g)) {
    const base = resolve(dirname(id.split('?')[0]!), path!)
    const file = [base, `${base}.scss`, resolve(dirname(base), `_${basename(base)}.scss`)].find((name) => existsSync(name))
    if (!file) continue

    const partial = readFileSync(file, 'utf8')
    if (maskComments(partial).includes('@apply')) throw new Error(`@apply doesn't work in a file loaded by Sass: ${file}`)
    assertNoApplyInPartials(partial, file)
  }
}

/** Vite keeps asking for a component's style block after it was removed, and would answer with the whole `.vue` file. */
export function isRemovedStyleBlock(id: string) {
  const [file, query = ''] = id.split('?')
  if (!file!.endsWith('.vue') || !/(?:^|&)type=style(?:&|$)/.test(query) || !existsSync(file!)) return false

  const index = Number(/(?:^|&)index=(\d+)/.exec(query)?.[1] ?? 0)
  return (readFileSync(file!, 'utf8').match(/^<style\b/gm) ?? []).length <= index
}

/**
 * Expands `@apply` before Sass runs. Tailwind's own build doesn't support Sass, and Sass itself stops at the `!` in
 * `@apply !flex`.
 */
export const ncTailwindApply = (): Plugin => {
  let expander: ReturnType<typeof createApplyExpander> | undefined
  let version = 0

  return {
    name: 'nc-tailwind-apply',
    enforce: 'pre',
    load: (id) => (isRemovedStyleBlock(id) ? '' : undefined),
    async transform(code, id) {
      if (!/\.(?:scss|sass)(?:$|\?)/.test(id)) return

      assertNoApplyInPartials(code, id)
      if (!code.includes('@apply')) return

      this.addWatchFile(THEME)
      this.addWatchFile(TOKENS)

      const modified = Math.max(statSync(THEME).mtimeMs, statSync(TOKENS).mtimeMs)
      if (!expander || modified !== version) {
        version = modified
        expander = createApplyExpander()
      }

      const output = (await expander)(code, id)
      if (!output.hasChanged()) return

      return { code: output.toString(), map: output.generateMap({ source: id, hires: true }) }
    },
  }
}

export default ncTailwindApply
