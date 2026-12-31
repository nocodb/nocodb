import { UITypes } from 'nocodb-sdk'

export const COLUMN_HEADER_HEIGHT_IN_PX = 32
export const CELL_BOTTOM_BORDER_IN_PX = 1
export const MAX_SELECTED_ROWS = 100
export const ADD_NEW_COLUMN_WIDTH = 60
// width of the strip right of the freeze divider that auto-scrolls a column drag left
export const COLUMN_DRAG_LEFT_SCROLL_ZONE = 40
export const EDIT_INTERACTABLE = [UITypes.SingleSelect, UITypes.MultiSelect, UITypes.User, UITypes.Links]
export const ROW_META_COLUMN_WIDTH = 80
export const MOBILE_ROW_META_COLUMN_WIDTH = 56
export const ROW_COLOR_BORDER_WIDTH = 4

export const CHUNK_SIZE = 50

// Above this many rows, clearing a search doesn't look up the row's position: numbering every row costs too much
export const MAX_ROW_POSITION_LOOKUP_ROWS = 200_000

export const shouldLookupRowPosition = (totalRows: number) => totalRows <= MAX_ROW_POSITION_LOOKUP_ROWS

// Groups fetched per group-by request.
export const GROUP_CHUNK_SIZE = 100
export const GROUP_HEADER_HEIGHT = 48
export const GROUP_EXPANDED_BOTTOM_PADDING = 0
export const GROUP_PADDING = 12
// Group header menu button: its size, and its left edge measured from the header's right edge
export const GROUP_MENU_BUTTON_SIZE = 28
export const GROUP_MENU_BUTTON_RIGHT_OFFSET = 36

export const AGGREGATION_HEIGHT = 36

// Frozen fields (row-number gutter excluded) may take at most this share of the grid viewport
export const FROZEN_AREA_MAX_WIDTH_RATIO = 3 / 4

/** Column names in the grid header */
export const GRID_HEADER_FONT = '550 12px Inter'
