<script lang="ts">
import {
  Text,
  computed,
  defineComponent,
  h,
  inject,
  isVNode,
  nextTick,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { useResizeObserver } from '@vueuse/core'
import type { CSSProperties, PropType, VNodeChild } from 'vue'
import GeneralLoader from '../general/Loader.vue'
import { useNcUiApp } from './lib/app'
import { FormItemInj } from './lib/context'
import type { PopupPlacement } from './lib/popupPosition'
import { entriesFromOptions, entriesFromSlot, plainSelectValue, textOfNodes, withUniqueKeys } from './lib/selectOptions'
import type { NcSelectEntry, NcSelectOptionType } from './lib/selectOptions'
import GeneralIcon from './lib/Icon.vue'
import NcEmpty from './Empty.vue'
import NcPopup from './Popup.vue'
import NcSelectList from './SelectList.vue'

let uid = 0

/** Height of the empty state with its picture */
const EMPTY_HEIGHT = 142

/** Every select in the app. Screens use `NcSelect`, which adds the standard frame; this one has no opinion about looks. */
export default defineComponent({
  name: 'NcSelectBase',
  props: {
    value: { type: null as any, default: undefined },
    /** `combobox` is a text input with suggestions: the value is whatever was typed */
    mode: { type: String as PropType<'multiple' | 'tags' | 'combobox'>, default: undefined },
    options: { type: Array as PropType<NcSelectOptionType[]>, default: undefined },
    id: { type: String, default: undefined },
    size: { type: String as PropType<'small' | 'middle' | 'large'>, default: undefined },
    placeholder: { type: null as any, default: undefined },
    disabled: Boolean,
    loading: Boolean,
    bordered: { type: Boolean, default: true },
    allowClear: Boolean,
    showArrow: { type: Boolean, default: undefined },
    showSearch: { type: Boolean, default: undefined },
    searchValue: { type: String, default: undefined },
    filterOption: {
      type: [Boolean, Function] as PropType<boolean | ((input: string, option: any) => boolean)>,
      default: undefined,
    },
    /** Option prop to search in. Default: the value and the visible text */
    optionFilterProp: { type: String, default: undefined },
    /** Option prop shown for the selected value. Default: the option's own content */
    optionLabelProp: { type: String, default: undefined },
    open: { type: Boolean, default: undefined },
    defaultOpen: Boolean,
    autofocus: Boolean,
    /** Default: `bottomLeft`, `bottomRight` in right-to-left languages */
    placement: { type: String as PropType<PopupPlacement>, default: undefined },
    // Ends mid-row at the default row size, so a longer list visibly continues
    listHeight: { type: Number, default: 280 },
    /** Height of the option rows: small 28px, medium 32px, relaxed 34px, large 38px. The default here sets it for every select. */
    itemSize: { type: String as PropType<'small' | 'medium' | 'relaxed' | 'large'>, default: 'medium' },
    dropdownClassName: { type: String, default: undefined },
    dropdownStyle: { type: Object as PropType<CSSProperties>, default: undefined },
    /** `false`: at least as wide as the control. A number: that width. */
    dropdownMatchSelectWidth: { type: [Boolean, Number] as PropType<boolean | number>, default: true },
    /** `null` keeps the dropdown closed while there is nothing to show */
    notFoundContent: { type: null as any, default: undefined },
    maxTagCount: { type: [Number, String] as PropType<number | 'responsive'>, default: undefined },
  },
  emits: [
    'update:value',
    'update:open',
    'change',
    'select',
    'deselect',
    'search',
    'clear',
    'focus',
    'blur',
    'dropdownVisibleChange',
  ],
  setup(props, { slots, attrs, emit, expose }) {
    const formItem = inject(FormItemInj, null)

    const listId = `nc_select_${++uid}`

    const rootRef = ref<HTMLElement>()

    const inputRef = ref<HTMLInputElement>()

    const mirrorRef = ref<HTMLElement>()

    const overflowRef = ref<HTMLElement>()

    const popup = ref<any>()

    const list = ref<any>()

    const isMultiple = computed(() => props.mode === 'multiple' || props.mode === 'tags')

    const isCombobox = computed(() => props.mode === 'combobox')

    const canSearch = computed(() => isCombobox.value || (props.showSearch ?? isMultiple.value))

    const values = computed<any[]>(() => {
      if (Array.isArray(props.value) && isMultiple.value) return props.value.map(plainSelectValue)
      if (props.value === undefined || (isMultiple.value && props.value === null)) return []
      return [plainSelectValue(props.value)]
    })

    /** Labels that came with the value, as `{ value, label }` */
    const ownLabels = computed(() => {
      const given = Array.isArray(props.value) ? props.value : [props.value]
      return new Map<any, any>(given.filter((v) => v?.label !== undefined).map((v) => [plainSelectValue(v), v.label]))
    })

    const isSelected = (value: any) => !isCombobox.value && values.value.includes(value)

    /* Search */

    const { isRtl } = useNcUiApp()

    const localSearch = ref('')

    const search = computed(() => (isCombobox.value ? String(props.value ?? '') : props.searchValue ?? localSearch.value))

    /* Options, read again on every render because slots can change */

    let entries: NcSelectEntry[] = []

    let rows: NcSelectEntry[] = []

    /** Selected options that are no longer in the list keep their label */
    let known = new Map<any, NcSelectEntry>()

    const entryOf = (value: any) => entries.find((entry) => !entry.isGroup && entry.value === value) ?? known.get(value)

    const contains = (text: unknown, query: string) =>
      (typeof text === 'object' ? textOfNodes(text) : String(text ?? '')).toUpperCase().includes(query.toUpperCase())

    const matches = (entry: NcSelectEntry) => {
      const query = search.value
      if (typeof props.filterOption === 'function') return props.filterOption(query, entry.data)

      const prop = props.optionFilterProp
      if (!prop) return contains(entry.value, query) || contains(entry.render(), query)
      return contains(entry.data[prop] ?? (prop === 'children' ? entry.render() : ''), query)
    }

    const matchesGroup = (group: NcSelectEntry) => {
      const query = search.value
      // Filters search an option's `key`; a group's is internal
      if (typeof props.filterOption === 'function') return props.filterOption(query, { ...group.data, key: undefined })
      return contains(group.render(), query)
    }

    /** Opened with a search text: all options are drawn once, unseen, for the size to keep */
    const isSizing = ref(false)

    const filterRows = () => {
      let all = entries

      if (props.mode === 'tags') {
        const own = (value: any): NcSelectEntry => ({ key: value, value, data: { value }, attrs: {}, render: () => value })
        const missing = values.value.filter((value) => !entries.some((entry) => entry.value === value))
        all = [...entries, ...missing.map(own)]
      }

      if (!search.value || props.filterOption === false) return all

      if (isSizing.value) {
        // Without the "create <typed text>" row some screens add while searching
        const listed = all.filter((entry) => entry.isGroup || entry.value !== search.value)
        return listed.length ? listed : all
      }

      let isGroupFound = false

      const found = all.filter((entry, i) => {
        if (!entry.isGroup) return (entry.isInGroup && isGroupFound) || matches(entry)

        // Found by its name, a group keeps all its options
        isGroupFound = matchesGroup(entry)
        if (isGroupFound) return true

        // Else it stays while one of its options does
        for (let j = i + 1; all[j]?.isInGroup; j++) if (matches(all[j]!)) return true
        return false
      })

      if (props.mode === 'tags' && !all.some((entry) => entry.value === search.value)) {
        const value = search.value
        found.unshift({ key: value, value, data: { value }, attrs: {}, render: () => value })
      }

      return found
    }

    const collect = () => {
      entries = withUniqueKeys(
        props.options ? entriesFromOptions(props.options, slots.option) : entriesFromSlot(slots.default?.()),
      )
      rows = filterRows()

      const next = new Map<any, NcSelectEntry>()
      for (const value of values.value) {
        const entry = entryOf(value)
        if (entry) next.set(value, entry)
      }
      known = next
    }

    const isFocused = ref(false)

    /* Open state */

    const localOpen = ref(props.defaultOpen)

    const isOpen = computed(() => !props.disabled && (props.open ?? localOpen.value))

    const isShown = () => isOpen.value && (rows.length > 0 || props.notFoundContent !== null)

    const setOpen = (value: boolean) => {
      if (props.disabled || value === isOpen.value) return

      localOpen.value = value
      emit('update:open', value)
      emit('dropdownVisibleChange', value)
    }

    watch(
      () => props.disabled,
      (disabled) => {
        if (!disabled) return
        localOpen.value = false
        isFocused.value = false
      },
    )

    /* Active row */

    const activeKey = ref<string | number | null>(null)

    const activeIndex = () => {
      const index = rows.findIndex((row) => !row.isGroup && !row.disabled && row.key === activeKey.value)
      if (index >= 0) return index
      if (isCombobox.value) return -1

      if (!isMultiple.value && !search.value) {
        const selected = rows.findIndex((row) => !row.isGroup && !row.disabled && isSelected(row.value))
        if (selected >= 0) return selected
      }

      return rows.findIndex((row) => !row.isGroup && !row.disabled)
    }

    const scrollToActive = () => nextTick(() => list.value?.scrollToIndex(activeIndex()))

    const moveActive = (step: 1 | -1) => {
      const count = rows.length
      let index = activeIndex()
      if (index < 0 && step < 0) index = 0

      for (let i = 0; i < count; i++) {
        index = (index + step + count) % count
        if (rows[index]!.isGroup || rows[index]!.disabled) continue

        activeKey.value = rows[index]!.key
        return scrollToActive()
      }
    }

    /* Changing the value */

    const commit = (next: any[]) => {
      const current = values.value
      if (next.length === current.length && next.every((value, i) => value === current[i])) return

      const options = next.map((value) => entryOf(value)?.data ?? (props.mode === 'tags' ? { value } : {}))
      const value = isMultiple.value ? next : next[0]

      emit('update:value', value)
      emit('change', value, isMultiple.value ? options : options[0])
      nextTick(() => formItem?.onChange())
    }

    const setSearch = (text: string) => {
      if (search.value === text) return

      localSearch.value = text
      activeKey.value = null
      if (isCombobox.value) commit([text])
      emit('search', text)
    }

    const remove = (value: any) => {
      commit(values.value.filter((v) => v !== value))
      emit('deselect', value, entryOf(value)?.data)
    }

    const pick = (row: NcSelectEntry) => {
      if (row.disabled) return

      if (!isMultiple.value) {
        commit([row.value])
        emit('select', row.value, row.data)
        return setOpen(false)
      }

      activeKey.value = row.key

      if (values.value.includes(row.value)) {
        remove(row.value)
      } else {
        commit([...values.value, row.value])
        emit('select', row.value, row.data)
      }

      localSearch.value = ''
    }

    /** Adds the typed text as a tag */
    const commitText = () => {
      const text = search.value.trim()
      if (props.mode === 'tags' && text && !values.value.includes(text)) commit([...values.value, text])
      localSearch.value = ''
    }

    const clear = () => {
      commit([])
      emit('clear')
      setSearch('')
      setOpen(false)
    }

    watch(isOpen, (open) => {
      activeKey.value = null

      if (open) scrollToActive()
      else if (!isMultiple.value && !isCombobox.value) setSearch('')
    })

    /* Focus */

    let isPressedInPopup = false

    let pressTimer: ReturnType<typeof setTimeout> | undefined

    const isInPopup = (target: EventTarget | null) => !!target && !!popup.value?.popupRef?.contains(target as Node)

    const focus = () => inputRef.value?.focus({ preventScroll: true })

    /** Fires for anything pressed in the dropdown, also in popups opened from it */
    const onPopupPress = () => {
      const hadFocus = isFocused.value
      isPressedInPopup = true
      clearTimeout(pressTimer)

      pressTimer = setTimeout(() => {
        isPressedInPopup = false
        if (hadFocus && isOpen.value && (!document.activeElement || document.activeElement === document.body)) focus()
      })
    }

    const onFocus = (e: FocusEvent) => {
      if (isFocused.value) return
      isFocused.value = true
      emit('focus', e)
    }

    const onBlur = (e: FocusEvent) => {
      // The dropdown can hold inputs of its own
      if (isPressedInPopup || isInPopup(e.relatedTarget)) return

      isFocused.value = false

      if (search.value && isMultiple.value) commitText()

      setOpen(false)
      emit('blur', e)
      formItem?.onBlur()
    }

    const onDocumentPress = (e: MouseEvent) => {
      if (isPressedInPopup || rootRef.value?.contains(e.target as Node) || isInPopup(e.target)) return

      isFocused.value = document.activeElement === inputRef.value
      setOpen(false)
    }

    watch(
      isOpen,
      (open) => {
        if (open) document.addEventListener('mousedown', onDocumentPress)
        else document.removeEventListener('mousedown', onDocumentPress)
      },
      { immediate: true },
    )

    const onSelectorMousedown = (e: MouseEvent) => {
      if (e.button) return

      const isInput = e.target === inputRef.value
      if (!isInput) e.preventDefault()

      // Pressing the text while searching moves the caret, it doesn't close
      if (isOpen.value && (isCombobox.value || (canSearch.value && isInput))) return

      setOpen(!isOpen.value)
    }

    const onSelectorClick = (e: MouseEvent) => {
      if (e.target !== inputRef.value) focus()
    }

    /* Keyboard */

    let isErasingText = false

    const onKeyup = () => (isErasingText = false)

    const onKeydown = (e: KeyboardEvent) => {
      // Safari ends the composition before this Enter; only its key code (229) tells
      if (props.disabled || e.isComposing || e.keyCode === 229) return

      const wasOpen = isOpen.value

      switch (e.key) {
        case 'Escape':
          // Chrome empties a search input on Escape, but here the text is the value
          if (isCombobox.value) e.preventDefault()
          if (!wasOpen) return
          e.stopPropagation()
          return setOpen(false)

        case 'Enter': {
          if (!isCombobox.value || (wasOpen && activeIndex() >= 0)) e.preventDefault()
          if (!wasOpen) return props.mode === 'tags' && search.value.trim() ? commitText() : setOpen(true)

          const row = rows[activeIndex()]
          if (row) pick(row)
          else if (!isMultiple.value) setOpen(false)
          return
        }

        case 'ArrowDown':
        case 'ArrowUp':
          e.preventDefault()
          if (wasOpen) moveActive(e.key === 'ArrowDown' ? 1 : -1)
          else setOpen(true)
          return

        case 'Backspace':
          if (search.value) isErasingText = true
          else if (isMultiple.value && !isErasingText && values.value.length) remove(values.value.at(-1))
          return

        case 'Tab':
        case 'Shift':
        case 'Control':
        case 'Alt':
        case 'Meta':
          return
      }

      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.target === inputRef.value) setOpen(true)
    }

    /** The open menu's size. Searching keeps its width; the height follows the results. */
    const keptSize = shallowRef<{ width: number; height: number }>()

    const keptStyle = computed<CSSProperties | undefined>(
      () =>
        keptSize.value && {
          minWidth: props.dropdownMatchSelectWidth === false ? `${keptSize.value.width}px` : undefined,
        },
    )

    const keepSize = () => {
      if (keptSize.value || isCombobox.value || !isOpen.value) return

      const menu = document.getElementById(`${listId}_list`)?.closest<HTMLElement>('.rc-virtual-list-holder')
      if (menu?.offsetWidth) keptSize.value = { width: menu.offsetWidth, height: menu.offsetHeight }
    }

    watch(isOpen, (open) => {
      if (open) keptSize.value = undefined
      isSizing.value = open && !!search.value && !isCombobox.value && props.filterOption !== false
    })

    watch(
      isSizing,
      (sizing) => {
        if (!sizing) return
        keepSize()
        isSizing.value = false
      },
      { flush: 'post' },
    )

    const onInput = (e: Event) => {
      keepSize()
      setSearch((e.target as HTMLInputElement).value)
      setOpen(true)
    }

    /* Tags */

    const searchWidth = ref(0)

    watch([search, mirrorRef], () => (searchWidth.value = mirrorRef.value?.scrollWidth ?? 0), { flush: 'post' })

    const fittingTags = ref(Number.POSITIVE_INFINITY)

    const tagWidths = new Map<any, number>()

    const REST_WIDTH = 48

    const fitTags = () => {
      const overflow = overflowRef.value
      if (props.maxTagCount !== 'responsive' || !overflow?.clientWidth) return

      overflow.querySelectorAll<HTMLElement>('[data-tag-index]').forEach((el) => {
        tagWidths.set(values.value[Number(el.dataset.tagIndex)], el.offsetWidth)
      })

      const widths = values.value.map((value) => tagWidths.get(value))
      if (widths.includes(undefined)) return (fittingTags.value = Number.POSITIVE_INFINITY)

      let used = 0
      let count = 0
      for (const width of widths) {
        used += width!
        if (used > overflow.clientWidth - (count === widths.length - 1 ? 0 : REST_WIDTH)) break
        count++
      }

      fittingTags.value = Math.max(count, 1)
    }

    useResizeObserver(rootRef, fitTags)

    onUpdated(fitTags)

    onMounted(() => {
      fitTags()
      if (props.autofocus) focus()
      if (isOpen.value) scrollToActive()
    })

    onBeforeUnmount(() => {
      clearTimeout(pressTimer)
      document.removeEventListener('mousedown', onDocumentPress)
    })

    expose({ focus, blur: () => inputRef.value?.blur() })

    /* Render */

    const labelOf = (value: any): VNodeChild => {
      if (ownLabels.value.has(value)) return ownLabels.value.get(value)

      const entry = entryOf(value)
      if (!entry) return value === null ? undefined : (String(value) as any)

      const prop = props.optionLabelProp
      return prop && prop !== 'children' ? entry.data[prop] ?? (value as any) : entry.render()
    }

    /** Text without its own element, which can't get an ellipsis inside a flex box. */
    const isPlainText = (node: unknown): boolean =>
      Array.isArray(node)
        ? node.length > 0 && node.every(isPlainText)
        : typeof node === 'string' || typeof node === 'number' || (isVNode(node) && node.type === Text)

    const titleOf = (value: any) => {
      const label = labelOf(value)
      return entryOf(value)?.title ?? (typeof label === 'string' || typeof label === 'number' ? String(label) : undefined)
    }

    const renderInput = (editable: boolean) =>
      h('input', {
        'ref': inputRef,
        'id': props.id ?? formItem?.id.value,
        'type': 'search',
        'class': ['ant-select-selection-search-input', { 'ant-input': isCombobox.value }],
        'role': 'combobox',
        'autocomplete': 'off',
        'aria-haspopup': 'listbox',
        'aria-expanded': isShown(),
        'aria-autocomplete': 'list',
        'aria-controls': isShown() ? `${listId}_list` : undefined,
        'aria-activedescendant': isShown() && activeIndex() >= 0 ? `${listId}_list_${activeIndex()}` : undefined,
        ...Object.fromEntries(Object.entries(attrs).filter(([name]) => name.startsWith('aria-'))),
        'disabled': props.disabled,
        'readonly': !editable,
        'unselectable': editable ? undefined : 'on',
        'value': editable ? search.value : '',
        'style': { opacity: editable ? undefined : 0 },
        onInput,
        onFocus,
        onBlur,
      })

    const renderPlaceholder = () =>
      h('span', { class: 'ant-select-selection-placeholder' }, [slots.placeholder?.() ?? props.placeholder])

    const renderSingle = () => {
      const text = canSearch.value ? search.value : ''
      const [value] = values.value
      const label = values.value.length && !isCombobox.value ? labelOf(value) : undefined
      const hasItem = values.value.length > 0 && !isCombobox.value && !(value === null && !entryOf(value))

      return [
        h('span', { class: 'ant-select-selection-search' }, [renderInput(canSearch.value)]),
        hasItem && !text
          ? h('span', { class: 'ant-select-selection-item', title: titleOf(value) }, [
              isPlainText(label) ? h('span', { class: 'truncate' }, [label]) : label,
            ])
          : null,
        !hasItem && !text ? renderPlaceholder() : null,
      ]
    }

    const renderTag = (value: any, index: number) => {
      const label = labelOf(value)
      const isRemovable = !props.disabled && !entryOf(value)?.disabled
      const onClose = (e?: Event) => {
        e?.stopPropagation?.()
        remove(value)
      }

      const content = slots.tagRender
        ? h('span', [
            slots.tagRender({
              label,
              value,
              disabled: props.disabled,
              closable: isRemovable,
              onClose,
              option: entryOf(value)?.data,
            }),
          ])
        : h(
            'span',
            {
              class: ['ant-select-selection-item', { 'ant-select-selection-item-disabled': !isRemovable }],
              title: titleOf(value),
            },
            [
              h('span', { class: 'ant-select-selection-item-content' }, [label]),
              isRemovable
                ? h(
                    'span',
                    {
                      'class': 'ant-select-selection-item-remove',
                      'aria-hidden': true,
                      'onMousedown': (e: MouseEvent) => {
                        e.preventDefault()
                        e.stopPropagation()
                      },
                      'onClick': onClose,
                    },
                    [h(GeneralIcon, { icon: 'close', class: 'ant-select-selection-item-remove-icon' } as any)],
                  )
                : null,
            ],
          )

      return h('div', { 'key': `tag-${String(value)}`, 'class': 'ant-select-selection-overflow-item', 'data-tag-index': index }, [
        content,
      ])
    }

    const renderMultiple = () => {
      const editable = props.mode === 'tags' || (canSearch.value && (isOpen.value || isFocused.value))
      const limit = props.maxTagCount === 'responsive' ? fittingTags.value : Number(props.maxTagCount ?? Number.POSITIVE_INFINITY)
      const shown = values.value.slice(0, limit)
      const hiddenCount = values.value.length - shown.length

      return [
        h('div', { ref: overflowRef, class: 'ant-select-selection-overflow' }, [
          ...shown.map(renderTag),
          hiddenCount
            ? h('div', { key: 'rest', class: 'ant-select-selection-overflow-item ant-select-selection-overflow-item-rest' }, [
                h('span', { class: 'ant-select-selection-item' }, [
                  h('span', { class: 'ant-select-selection-item-content' }, `+${hiddenCount}`),
                ]),
              ])
            : null,
          h('div', { key: 'search', class: 'ant-select-selection-overflow-item ant-select-selection-overflow-item-suffix' }, [
            h('div', { class: 'ant-select-selection-search', style: { width: `${searchWidth.value}px` } }, [
              renderInput(editable),
              h('span', { 'ref': mirrorRef, 'class': 'ant-select-selection-search-mirror', 'aria-hidden': true }, [
                search.value,
                '\u00A0',
              ]),
            ]),
          ]),
        ]),
        !values.value.length && !search.value ? renderPlaceholder() : null,
      ]
    }

    const renderMenu = () => {
      if (!rows.length) {
        return h(
          'div',
          {
            id: `${listId}_list`,
            role: 'listbox',
            class: [
              'ant-select-item-empty',
              { 'nc-select-empty-short': (keptSize.value?.height ?? EMPTY_HEIGHT) < EMPTY_HEIGHT },
            ],
            style: keptStyle.value,
            onMousedown: (e: Event) => e.preventDefault(),
          },
          [slots.notFoundContent?.() ?? props.notFoundContent ?? h(NcEmpty, { class: 'ant-empty-small' })],
        )
      }

      return h(NcSelectList, {
        ref: list,
        id: listId,
        rows,
        activeIndex: activeIndex(),
        isSelected,
        multiple: isMultiple.value,
        height: props.listHeight,
        style: keptStyle.value,
        onHover: (index: number) => (activeKey.value = rows[index]?.key ?? null),
        onPick: pick,
      })
    }

    const renderArrow = (isShownArrow: boolean) => {
      if (!isShownArrow) return null

      const icon = props.loading
        ? h(GeneralLoader, { size: 'small' } as any)
        : slots.suffixIcon?.() ?? h(GeneralIcon, { icon: 'arrowDown', class: 'nc-select-expand-btn' } as any)

      return h('span', { 'class': 'ant-select-arrow', 'aria-hidden': true }, [icon])
    }

    const renderClear = () => {
      if (!props.allowClear || props.disabled || (!search.value && !values.value.some((v) => v !== null && v !== ''))) return null

      return h(
        'span',
        {
          'class': 'ant-select-clear',
          'aria-hidden': true,
          'onMousedown': (e: MouseEvent) => {
            e.preventDefault()
            e.stopPropagation()
            clear()
          },
        },
        [slots.clearIcon?.() ?? h(GeneralIcon, { icon: 'ncXCircle' } as any)],
      )
    }

    return () => {
      collect()

      const hasArrow = props.showArrow ?? (props.loading || (!isMultiple.value && !isCombobox.value))
      const matchWidth = props.dropdownMatchSelectWidth

      return h(
        'div',
        {
          ref: rootRef,
          class: [
            'ant-select',
            isMultiple.value ? 'ant-select-multiple' : 'ant-select-single',
            {
              'ant-select-auto-complete': isCombobox.value,
              'ant-select-sm': props.size === 'small',
              'ant-select-lg': props.size === 'large',
              'ant-select-borderless': !props.bordered,
              'ant-select-allow-clear': props.allowClear,
              'ant-select-show-arrow': hasArrow,
              'ant-select-show-search': canSearch.value,
              'ant-select-disabled': props.disabled,
              'ant-select-loading': props.loading,
              'ant-select-open': isOpen.value,
              'ant-select-focused': isFocused.value,
            },
          ],
          onKeydown,
          onKeyup,
        },
        [
          h(
            NcPopup,
            {
              ref: popup,
              visible: isShown(),
              trigger: [],
              prefix: 'ant-select-dropdown',
              placement: props.placement ?? (isRtl.value ? 'bottomRight' : 'bottomLeft'),
              popupClass: [
                props.dropdownClassName,
                `nc-select-items-${props.itemSize}`,
                { 'ant-select-dropdown-empty': !rows.length, 'nc-select-dropdown-fit': matchWidth === false },
              ],
              popupStyle: props.dropdownStyle,
              matchWidth: matchWidth === false ? 'min' : matchWidth === true ? 'exact' : matchWidth,
              onPress: onPopupPress,
            },
            {
              default: () => [
                h('div', { class: 'ant-select-selector', onMousedown: onSelectorMousedown, onClick: onSelectorClick }, [
                  isMultiple.value ? renderMultiple() : renderSingle(),
                ]),
              ],
              popup: () => (slots.dropdownRender ? slots.dropdownRender({ menuNode: renderMenu() }) : [renderMenu()]),
            },
          ),
          renderArrow(hasArrow),
          renderClear(),
        ],
      )
    }
  },
})
</script>

<style lang="scss">
@use './styles/row-icon' as *;

@include row-icon(
  '.ant-select-item-option-content, .ant-select-selection-item',
  $own-color:
    '.ant-select-selection-item-remove, .ant-select-item-option[class*="text-nc-content-purple"] .ant-select-item-option-content',
  $disabled: '.ant-select-item-option-disabled .ant-select-item-option-content, .ant-select-disabled .ant-select-selection-item'
);

@layer nc-components {
  :where(.ant-select) {
    position: relative;
    display: inline-block;
    font-size: 13px;
    line-height: 22px;
    color: var(--nc-content-gray);
    cursor: pointer;
  }

  :where(.ant-select-selector) {
    position: relative;
    display: flex;
    width: 100%;
    height: 32px;
    padding: 0 11px;
    background-color: var(--nc-bg-default);
    border: 1px solid var(--nc-border-gray-medium);
    border-radius: 8px;
    transition: border-color 0.15s, box-shadow 0.15s;
  }

  :where(.ant-select-selector)::after {
    display: inline-block;
    width: 0;
    line-height: 30px;
    visibility: hidden;
    content: '\a0';
  }

  :where(.ant-select-sm .ant-select-selector) {
    height: 24px;
    padding: 0 7px;
  }

  :where(.ant-select-lg .ant-select-selector) {
    height: 40px;
  }

  :where(.ant-select:not(.ant-select-disabled):hover .ant-select-selector) {
    border-color: var(--nc-border-gray-dark);
  }

  :where(.ant-select-focused:not(.ant-select-disabled) .ant-select-selector) {
    border-color: var(--nc-border-brand);
    box-shadow: 0 0 0 2px var(--nc-shadow-selected, rgba(var(--rgb-color-brand-500), 0.24));
  }

  :where(.ant-select-disabled),
  :where(.ant-select-disabled .ant-select-selector) {
    cursor: not-allowed;
  }

  :where(.ant-select-disabled .ant-select-selector) {
    color: var(--nc-content-gray-disabled);
    background: var(--nc-bg-gray-light);
  }

  /* Search input */
  :where(.ant-select-selection-search-input) {
    width: 100%;
    margin: 0;
    padding: 0;
    color: inherit;
    cursor: inherit;
    background: transparent;
    border: none;
    outline: none;
    appearance: none;
  }

  :where(.ant-select-selection-search-input)::-webkit-search-cancel-button {
    display: none;
    appearance: none;
  }

  :where(.ant-select-show-search .ant-select-selector) {
    cursor: text;
  }

  :where(.ant-select-single .ant-select-selection-search) {
    position: absolute;
    inset: 0 11px;
  }

  :where(.ant-select-single.ant-select-show-arrow .ant-select-selection-search) {
    inset-inline-end: 25px;
  }

  :where(.ant-select-single .ant-select-selection-search-input) {
    height: 100%;
  }

  /* Selected value */
  :where(.ant-select-selection-item) {
    position: relative;
    flex: auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    user-select: none;
  }

  :where(.ant-select-selection-placeholder) {
    flex: auto;
    overflow: hidden;
    color: var(--nc-content-gray-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
    pointer-events: none;
  }

  :where(.ant-select-single .ant-select-selection-item, .ant-select-single .ant-select-selection-placeholder) {
    line-height: 30px;
  }

  :where(.ant-select-single.ant-select-sm .ant-select-selection-item),
  :where(.ant-select-single.ant-select-sm .ant-select-selection-placeholder) {
    line-height: 22px;
  }

  :where(.ant-select-single.ant-select-lg .ant-select-selection-item),
  :where(.ant-select-single.ant-select-lg .ant-select-selection-placeholder) {
    line-height: 38px;
  }

  :where(.ant-select-single.ant-select-show-arrow .ant-select-selection-item),
  :where(.ant-select-single.ant-select-show-arrow .ant-select-selection-placeholder) {
    padding-inline-end: 18px;
  }

  :where(.ant-select-single.ant-select-open .ant-select-selection-item) {
    color: var(--nc-content-gray-muted);
  }

  /* Tags */
  :where(.ant-select-multiple .ant-select-selector) {
    flex-wrap: wrap;
    align-items: center;
    height: auto;
    min-height: 32px;
    padding: 1px 4px;
  }

  :where(.ant-select-multiple .ant-select-selector)::after {
    margin: 2px 0;
    line-height: 24px;
  }

  :where(.ant-select-multiple.ant-select-show-arrow .ant-select-selector),
  :where(.ant-select-multiple.ant-select-allow-clear .ant-select-selector) {
    padding-inline-end: 24px;
  }

  :where(.ant-select-selection-overflow) {
    position: relative;
    display: flex;
    flex: auto;
    flex-wrap: wrap;
    max-width: 100%;
  }

  :where(.ant-select-selection-overflow-item) {
    flex: none;
    align-self: center;
    max-width: 100%;
  }

  :where(.ant-select-multiple .ant-select-selection-item) {
    display: flex;
    flex: none;
    max-width: 100%;
    height: 24px;
    margin: 2px 4px 2px 0;
    padding: 0 4px 0 8px;
    line-height: 22px;
    cursor: default;
    background: var(--nc-bg-gray-light);
    border: 1px solid var(--nc-border-gray-medium);
    border-radius: 6px;
  }

  :where(.ant-select-disabled.ant-select-multiple .ant-select-selection-item) {
    color: var(--nc-content-gray-disabled);
    cursor: not-allowed;
  }

  :where(.ant-select-selection-item-content) {
    margin-inline-end: 4px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: pre;
  }

  :where(.ant-select-selection-item-remove) {
    display: inline-flex;
    align-items: center;
    color: var(--nc-content-gray-muted);
    cursor: pointer;
  }

  :where(.ant-select-selection-item-remove:hover) {
    color: var(--nc-content-gray);
  }

  :where(.ant-select-selection-item-remove-icon) {
    width: 12px;
    height: 12px;
  }

  :where(.ant-select-multiple .ant-select-selection-search) {
    position: relative;
    max-width: 100%;
    margin-inline-start: 7px;
  }

  :where(
      .ant-select-multiple .ant-select-selection-overflow-item + .ant-select-selection-overflow-item .ant-select-selection-search
    ) {
    margin-inline-start: 0;
  }

  :where(.ant-select-multiple .ant-select-selection-search-input),
  :where(.ant-select-selection-search-mirror) {
    height: 24px;
    line-height: 24px;
  }

  :where(.ant-select-multiple .ant-select-selection-search-input) {
    min-width: 4px;
  }

  :where(.ant-select-selection-search-mirror) {
    position: absolute;
    top: 0;
    left: 0;
    white-space: pre;
    visibility: hidden;
  }

  :where(.ant-select-multiple .ant-select-selection-placeholder) {
    position: absolute;
    top: 50%;
    right: 11px;
    left: 11px;
    transform: translateY(-50%);
  }

  /* Arrow and clear button */
  :where(.ant-select-arrow),
  :where(.ant-select-clear) {
    position: absolute;
    top: 50%;
    inset-inline-end: 11px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 12px;
    height: 12px;
    margin-top: -6px;
    font-size: 12px;
    line-height: 1;
    color: var(--nc-content-gray-muted);
  }

  :where(.ant-select-arrow) {
    pointer-events: none;
  }

  :where(.ant-select-arrow > *) {
    flex: none;
  }

  :where(.ant-select-clear) {
    z-index: 1;
    cursor: pointer;
    background: var(--nc-bg-default);
    border-radius: 50%;
    opacity: 0;
  }

  :where(.ant-select:hover .ant-select-clear, .ant-select-focused .ant-select-clear) {
    opacity: 1;
  }

  /* Dropdown */
  :where(.ant-select-dropdown) {
    z-index: 1050;
    --nc-popup-min-width: 160px;
    min-width: var(--nc-popup-min-width);
    padding: 4px 0;
    overflow: hidden;
    font-size: 13px;
    line-height: 1.54;
    color: var(--nc-content-gray);
    background-color: var(--nc-bg-default);
    border: 1px solid var(--nc-border-gray-medium);
    border-radius: 8px;
    outline: none;
    box-shadow: var(--nc-shadow-overlay);
  }

  /* As wide as its options, up to a limit; the control's own width still wins */
  :where(.nc-select-dropdown-fit) {
    max-width: min(480px, calc(100vw - 16px));
  }

  :where(.ant-select-item),
  :where(.ant-select-item-empty) {
    position: relative;
    display: block;
    min-height: 32px;
    padding: 5px 12px;
    line-height: 22px;
  }

  :where(.ant-select-item) {
    cursor: pointer;
  }

  /* Same as ROW_GAP in SelectList.vue */
  :where(.ant-select-item + .ant-select-item) {
    margin-top: 1px;
  }

  :where(.ant-select-item-empty) {
    display: flex;
    flex-direction: column;
    justify-content: center;
    color: var(--nc-content-gray-muted);
  }

  /* The list was shorter than the empty picture: text only, so the dropdown doesn't grow */
  .nc-select-empty-short .ant-empty {
    margin-block: 0 !important;
  }

  .nc-select-empty-short .ant-empty-image {
    display: none;
  }

  :where(.ant-select-item-group) {
    font-size: 12px;
    color: var(--nc-content-gray-muted);
    cursor: default;
  }

  :where(.ant-select-item-option) {
    display: flex;
  }

  :where(.ant-select-item-option-grouped) {
    padding-left: 24px;
  }

  :where(.ant-select-item-option-content) {
    @apply font-row;
    flex: auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :where(.ant-select-item-option-state) {
    display: flex;
    flex: none;
    align-items: center;
    color: var(--nc-content-brand);
  }

  :where(.ant-select-item-option-active) {
    background-color: var(--nc-bg-gray-light);
  }

  :where(.ant-select-item-option-selected:not(.ant-select-item-option-disabled)) {
    background-color: var(--nc-bg-brand);
  }

  :where(.ant-select-item-option-disabled) {
    color: var(--nc-content-gray-disabled);
    cursor: not-allowed;
  }
}

/* No frame at all, whatever frame the screen gives its selects */
// Nothing is drawn at these corners, and rounding them makes the cell's edge miss clicks
.nc-cell-field .ant-select.ant-select-borderless,
.nc-cell-field .ant-select.ant-select-borderless .ant-select-selector {
  border-radius: 0 !important;
}

.ant-select-borderless .ant-select-selector {
  background-color: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
}
</style>
