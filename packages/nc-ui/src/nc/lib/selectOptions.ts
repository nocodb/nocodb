import { Comment, Fragment, Text, camelize, isVNode } from 'vue'
import type { VNode, VNodeChild } from 'vue'

export interface NcSelectOptionType {
  value?: any
  label?: any
  disabled?: boolean
  title?: string
  options?: NcSelectOptionType[]
  [key: string]: any
}

export interface NcSelectEntry {
  key: string | number
  isGroup?: boolean
  isInGroup?: boolean
  value?: any
  disabled?: boolean
  /** What callers get in `filterOption`, `@change` and `@select` */
  data: NcSelectOptionType
  /** Class, style, listeners, `data-*` and `aria-*` for the row */
  attrs: Record<string, any>
  /** Native tooltip of the row. Options with their own markup only have one if they ask for it. */
  title?: string
  render: () => VNodeChild
}

const isRowAttr = (name: string) => /^(?:class|style|id|on[A-Z].*|data-.*|aria-.*)$/.test(name)

const rowAttrs = (props: Record<string, any>) => Object.fromEntries(Object.entries(props).filter(([name]) => isRowAttr(name)))

const textOf = (label: any) => (typeof label === 'string' || typeof label === 'number' ? String(label) : undefined)

const titleOf = (option: NcSelectOptionType, label?: any) =>
  option.title === undefined ? textOf(label) : option.title || undefined

const slotOf = (node: VNode): (() => VNodeChild) | undefined => {
  const children = node.children as any
  if (!children) return
  if (typeof children === 'function') return children
  if (Array.isArray(children) || typeof children === 'string') return () => children
  return children.default
}

/** A select also takes its value as `{ value, label }`. */
export const plainSelectValue = (value: any) =>
  value && typeof value === 'object' && ('value' in value || 'key' in value) ? value.value ?? value.key : value

/** Text of a rendered option, for searching and tooltips. */
export const textOfNodes = (nodes: any): string => {
  if (nodes === null || nodes === undefined || typeof nodes === 'boolean') return ''
  if (Array.isArray(nodes)) return nodes.map(textOfNodes).join('')
  if (!isVNode(nodes)) return String(nodes)
  if (nodes.type === Comment) return ''
  if (typeof nodes.children === 'string' || Array.isArray(nodes.children)) return textOfNodes(nodes.children)
  // A component, such as a tooltip around the label: its content is in the default slot
  return textOfNodes((nodes.children as any)?.default?.({}))
}

/** Reads options from the `options` prop. */
export const entriesFromOptions = (
  options: NcSelectOptionType[],
  renderOption?: (option: NcSelectOptionType) => VNodeChild,
  isInGroup = false,
): NcSelectEntry[] =>
  options.flatMap((option, index) => {
    if (Array.isArray(option.options)) {
      return [
        {
          key: `group-${option.key ?? option.label ?? index}`,
          isGroup: true,
          data: option,
          attrs: rowAttrs(option),
          title: titleOf(option, option.label),
          render: () => option.label,
        },
        ...entriesFromOptions(option.options, renderOption, true),
      ]
    }

    return [
      {
        key: option.key ?? option.value ?? `option-${index}`,
        value: option.value,
        disabled: option.disabled,
        isInGroup,
        data: option,
        attrs: rowAttrs(option),
        title: titleOf(option, option.label ?? option.value),
        render: () => (renderOption ? renderOption(option) : option.label ?? option.value),
      },
    ]
  })

/** Reads options written as `NcSelectOption` and `NcSelectOptGroup` in the default slot. */
export const entriesFromSlot = (nodes: VNode[] = [], isInGroup = false, keyPrefix = ''): NcSelectEntry[] =>
  nodes.flatMap((node, index) => {
    if (!isVNode(node) || node.type === Comment || node.type === Text) return []
    if (node.type === Fragment) {
      if (!Array.isArray(node.children)) return []

      // In a keyed `<template v-for>`, a `v-if` gives the same key to the option of every round
      const prefix = node.key === null ? keyPrefix : `${keyPrefix}${String(node.key)}:`
      return entriesFromSlot(node.children as VNode[], isInGroup, prefix)
    }

    const type = node.type as any
    const props: Record<string, any> = {}
    for (const name in node.props) props[isRowAttr(name) ? name : camelize(name)] = node.props[name]

    const slot = slotOf(node)

    if (type.isSelectOptGroup) {
      const labelSlot = (node.children as any)?.label as (() => VNodeChild) | undefined

      return [
        {
          key: `group-${keyPrefix}${String(node.key ?? props.label ?? index)}`,
          isGroup: true,
          data: props,
          attrs: rowAttrs(props),
          title: titleOf(props, props.label),
          render: () => labelSlot?.() ?? props.label,
        },
        ...entriesFromSlot(slot?.() as VNode[], true, keyPrefix),
      ]
    }

    if (!type.isSelectOption) return []

    const key = node.key ?? undefined
    const value = props.value === undefined ? key : props.value
    const rowKey = (key ?? value ?? `option-${index}`) as string | number

    return [
      {
        key: keyPrefix ? `${keyPrefix}${String(rowKey)}` : rowKey,
        value,
        disabled: props.disabled === '' || !!props.disabled,
        isInGroup,
        data: { ...props, key, value },
        // Tests find options by their `label`
        attrs: { ...rowAttrs(props), label: textOf(props.label) },
        title: titleOf(props, slot ? undefined : props.label ?? value),
        render: () => slot?.() ?? props.label ?? value,
      },
    ]
  })

/** An option listed twice, such as in "Suggested" and in "All", needs a row key of its own each time. */
export const withUniqueKeys = (entries: NcSelectEntry[]): NcSelectEntry[] => {
  const seen = new Set<string | number>()

  return entries.map((entry, index) => {
    const key = seen.has(entry.key) ? `${entry.key}~${index}` : entry.key
    seen.add(key)
    return key === entry.key ? entry : { ...entry, key }
  })
}
