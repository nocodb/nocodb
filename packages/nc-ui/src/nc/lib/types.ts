import type { CSSProperties } from 'vue'
import type { PopupPlacement } from './popupPosition'

export type NcButtonSize = 'xxsmall' | 'xsmall' | 'small' | 'medium' | 'xs'

export interface NcTableColumnProps<T extends object = Record<string, any>> {
  key: 'name' | 'action' | string
  // title is column header cell value and we can also pass i18n value as this is just used to render in UI
  title: string
  // minWidth is required to fix overflow col issue
  minWidth: number
  // provide width if we want col to be fixed width or provide basis value
  width?: number
  basis?: CSSProperties['flex-basis']
  padding?: CSSProperties['padding']
  align?: 'items-center' | 'items-start' | 'items-end'
  justify?: 'justify-center' | 'justify-start' | 'justify-end'
  showOrderBy?: boolean
  // dataIndex is used as key to extract data from row object
  dataIndex?: keyof T | (string & Record<never, never>)
  // name can be used as value, which will be used to display in header if title is absent and in data-test-id
  name?: string
  format?: (value: any, record: T) => any
  bodyCellClassName?: string
  headerCellClassName?: string
  [key: string]: any
}

export type SordDirectionType = 'asc' | 'desc' | undefined

export type NestedArray<T> = T | NestedArray<T>[]

export type MultiSelectRawValueType = Array<string | number>

export type RawValueType = string | number | MultiSelectRawValueType

export interface NcListItemType {
  value?: RawValueType
  label?: string
  ncItemDisabled?: boolean
  ncItemTooltip?: string
  /**
   * If the item is a group header, this will be the title of the group
   */
  ncGroupHeader?: boolean
  /**
   * If the list has groups then we need to add `ncGroupHeaderLabel` in each item, will he user in sorting and filtering the list
   */
  ncGroupHeaderLabel?: string
  [key: string]: any
}

export interface NcListSearchBasisOptionType {
  /**
   * The search basis info to use for the list.
   * This will tell user that the search is based on this property.
   */
  searchBasisInfo: string
  /**
   * The filter callback to use for the list.
   */
  filterCallback: (input: string, option: NcListItemType, index: Number) => boolean
}

/**
 * Props interface for a standalone NcListItem component.
 * Used both by NcList internally and anywhere an individual list-item
 * with consistent variant / state styling is needed.
 */
export interface NcListItemProps {
  /** The list item data object */
  option: NcListItemType
  /** Size variant — controls padding and min-height */
  variant?: 'default' | 'small' | 'medium'
  /** Custom row height set on the parent list */
  itemHeight?: number
  /** Index within the parent list (used for keyboard-active CSS class) */
  index?: number
  /** Key for reading the label from the option object */
  optionLabelKey?: string
  /** Whether this item is currently selected */
  isSelected?: boolean
  /** Whether this item is currently active / keyboard-focused */
  isActive?: boolean
  /** Show a checkmark icon when the item is selected */
  showSelectedOption?: boolean
  /**
   * Whether to render the selected-item background highlight.
   * NcList sets this to false while the user is moving with the keyboard
   * so the hover effect doesn't compete with the keyboard-active highlight.
   */
  showHoverEffect?: boolean
  /** Disable all pointer interaction (locked view) */
  isLocked?: boolean
  /** Extra CSS classes forwarded to the item root element */
  itemClassName?: string
  /** Extra CSS classes forwarded to group-header items */
  groupHeaderClassName?: string
  /** Placement for the item-level tooltip (ncItemTooltip) */
  itemTooltipPlacement?: PopupPlacement
  /**
   * Secondary info shown next to the label when the item was matched via
   * a search-basis option rather than by label text.
   */
  searchBasisInfo?: string
}

/**
 * Props interface for the List component
 */
export interface NcListProps {
  /** The currently selected value — absent/null while nothing is selected */
  value?: RawValueType | null
  /** The list of items to display */
  list: NcListItemType[]
  /**
   * The order of the groups in the list, this will be used to sort the groups in the list
   * @example
   * ```ts
   * const groupOrder = ['Group 1', 'Group 2', 'Group 3']
   * ```
   */
  groupOrder?: string[]

  /**
   * The key to use for accessing the value from a list item
   * @default 'value'
   */
  optionValueKey?: string
  /**
   * The key to use for accessing the label from a list item
   * @default 'label'
   */
  optionLabelKey?: string
  /** Whether the list is open or closed */
  open?: boolean
  /**
   * Whether to close the list after an item is selected
   * @default true
   */
  closeOnSelect?: boolean
  /** Placeholder text for the search input */
  searchInputPlaceholder?: string
  /**
   * Cut the placeholder with an ellipsis to the input's width. A focused input drops CSS
   * text-overflow, so a long placeholder would otherwise clip mid-word while typing.
   */
  fitSearchPlaceholder?: boolean
  /** Show search input box always */
  showSearchAlways?: boolean
  /** Whether to show the currently selected option */
  showSelectedOption?: boolean
  /**
   * Height of a row that is more than an icon, a name and a check mark, e.g. two lines, avatars, chips or a switch.
   * Leave it out for plain rows: they are 32px, like the options of NcSelect.
   */
  itemHeight?: number
  /** `small` (28px rows) is for a menu or panel that needs a denser list. The other two are the same. */
  variant?: 'default' | 'small' | 'medium'
  /** Custom filter function for list items */
  filterOption?: (input: string, option: NcListItemType, index: Number) => boolean
  /**
   * Indicates whether the component allows multiple selections.
   */
  isMultiSelect?: boolean
  /**
   * The minimum number of items required in the list to enable search functionality.
   */
  minItemsForSearch?: number
  /**
   * Whether the list is locked and cannot be interacted with
   */
  isLocked?: boolean

  /**
   * Show a loading spinner in place of the list body while data is being fetched.
   * Search input and header/footer slots stay visible.
   * @default false
   */
  isLoading?: boolean

  /**
   * The search box queries a server rather than the list already in memory.
   *
   * Local filtering is skipped, because `list` is then already the answer to
   * the query — re-filtering it would drop rows whose label does not literally
   * contain the query (a pull request matched on its body, say). Pair with
   * `@search-change` to run the fetch and `isLoading` while it is in flight.
   * @default false
   */
  serverSearch?: boolean

  /**
   * How long to wait after the last keystroke before `search-change` fires, in
   * milliseconds. Only relevant with `serverSearch`.
   * @default 300
   */
  searchDebounce?: number

  /**
   * Whether input should have border
   */
  inputBordered?: boolean

  listWrapperClassName?: string

  containerClassName?: string

  wrapperClassName?: string

  itemClassName?: string

  groupHeaderClassName?: string

  itemTooltipPlacement?: PopupPlacement

  /**
   * Whether to hide the top divider
   */
  hideTopDivider?: boolean

  emptyDescription?: string

  /**
   * Whether to stop propagation on item click
   */
  stopPropagationOnItemClick?: boolean

  /**
   * @Info - This will be used only if search result not found based on default search method.
   *
   * - With the help of search basis we can search list items based on different fields properties which are not visible for user.
   * - Also we will show this info to user in tooltip.
   *
   * @example
   * ```ts
   * const searchBasisOptions: NcListSearchBasisOptionType[] = [
   *  {
   *    searchBasisInfo: t('msg.info.matchedByButtonLabel'),
   *    filterCallback: (query, option) => {
   *      if (!option) return false
   *
   *      const column = option as ColumnType
   *
   *      return isButton(column) && searchCompare([(column.colOptions as ButtonType)?.label], query)
   *    },
   *  },
   *  {
   *    searchBasisInfo: t('msg.info.matchedByFieldDescription'),
   *    filterCallback: (query, option) => {
   *      if (!option) return false
   *
   *      const column = option as ColumnType
   *
   *      if (!column.description) return false
   *
   *      return searchCompare([column.description], query)
   *    },
   *  }
   * ]
   * ```
   */
  searchBasisOptions?: NcListSearchBasisOptionType[]

  /**
   * @default default
   */
  theme?: 'default' | 'ai'

  resetHoverEffectOnMouseLeave?: boolean

  /** Focus search input on open */
  focusSearchOnOpen?: boolean
}

export type NcDropdownPlacement =
  | 'bottom'
  | 'top'
  | 'bottomLeft'
  | 'bottomRight'
  | 'topLeft'
  | 'topRight'
  | 'topCenter'
  | 'bottomCenter'
  | 'right'
  | 'rightTop'
  | 'rightBottom'
  | 'left'
  | 'leftTop'
  | 'leftBottom'

/** The shared open-delay state of the NcTooltips inside one NcTooltipProvider. */
export interface NcTooltipGroup {
  /** Milliseconds before a cold open; a tooltip's own `mouseEnterDelay` when undefined. */
  delay?: number
  /** Milliseconds before closing. */
  closeDelay?: number
  /** Milliseconds after a close during which the next tooltip opens instantly. */
  timeout: number
  /** The open delay a tooltip should use right now, given its own default in ms. */
  enterDelay: (own: number) => number
  onOpen: () => void
  onClose: () => void
  /**
   * Set when the provider owns a single popup that moves between its items,
   * the way Base UI's does. `NcTooltip` ignores this — only `NcTooltipItem`
   * hands itself over, so grouped `NcTooltip`s keep their own popup each.
   */
  glide?: {
    show: (anchor: HTMLElement, title: string) => void
    hide: (anchor: HTMLElement) => void
  }
}
