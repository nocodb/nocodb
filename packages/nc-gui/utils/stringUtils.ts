import { unref } from 'vue'
import { getI18n } from '~/plugins/a.i18n'

export function getHTMLEncodedText(htmlString: string) {
  const div = document.createElement('div')
  div.textContent = htmlString || ''
  return div.innerHTML
}

export const truncateText = (text: string, maxLength = 50) => {
  if (ncIsNullOrUndefined(text)) {
    return ''
  }
  text = `${text}`
  if (text.length <= maxLength) return text
  return `${text.substring(0, maxLength - 3)}...`
}

export const capitalize = (str?: string | null): string => {
  if (!str) return ''
  return str.charAt(0).toUpperCase() + str.slice(1)
}

/** Label for use after another word: "MCP Token" → "MCP token". English only, other languages have their own rules. */
export const toMidSentence = (label?: string | null): string => {
  if (!label) return ''
  if (!unref(getI18n().global.locale).startsWith('en')) return label

  return label.replace(/\b[A-Z][a-z]+\b/g, (word) => word.toLowerCase())
}
