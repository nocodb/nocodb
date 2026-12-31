import type { PropType } from '@vue/runtime-core'
import type { ColumnType, LinkToAnotherRecordType, LookupType, RollupType } from 'nocodb-sdk'
import { ButtonActionsType, RelationTypes, UITypes } from 'nocodb-sdk'
import type { Ref } from 'vue'

import CountIcon from '~icons/mdi/counter'

export const renderIcon = (column: ColumnType, relationColumn?: ColumnType) => {
  switch (column.uidt) {
    case UITypes.LinkToAnotherRecord:
    case UITypes.Links:
      switch ((column.colOptions as LinkToAnotherRecordType)?.type) {
        case RelationTypes.MANY_TO_MANY:
          return { icon: iconMap.mm_solid }
        case RelationTypes.HAS_MANY:
        case RelationTypes.ONE_TO_MANY:
          return { icon: iconMap.hm_solid }
        case RelationTypes.BELONGS_TO:
        case RelationTypes.MANY_TO_ONE:
          return { icon: iconMap.bt_solid }
        case RelationTypes.ONE_TO_ONE:
          return { icon: iconMap.oneToOneSolid, color: 'text-purple-500' }
      }
      break
    case UITypes.SpecificDBType:
      return { icon: iconMap.cellDb }
    case UITypes.Formula:
      return { icon: iconMap.cellFormula }
    case UITypes.Button:
      switch ((column.colOptions as LinkToAnotherRecordType)?.type) {
        case ButtonActionsType.Ai:
          return { icon: iconMap.cellAiButton }
        default:
          return { icon: iconMap.cellButton }
      }
    case UITypes.QrCode:
      return { icon: iconMap.cellQrCode }
    case UITypes.Barcode:
      return { icon: iconMap.cellBarcode }
    case UITypes.Lookup:
      switch ((relationColumn?.colOptions as LinkToAnotherRecordType)?.type) {
        case RelationTypes.MANY_TO_MANY:
          return { icon: iconMap.cellLookup, color: 'text-pink-500', hex: '#FC3AC6' }
        case RelationTypes.HAS_MANY:
          return { icon: iconMap.cellLookup, color: 'text-orange-500', hex: '#FA8231' }
        case RelationTypes.BELONGS_TO:
          return { icon: iconMap.cellLookup, color: 'text-blue-500', hex: '#36BFFF' }
        case RelationTypes.ONE_TO_ONE:
          return {
            icon: iconMap.cellLookup,
            color: 'text-purple-500 dark:text-nc-content-purple-medium',
            hex: '#7D26CD',
            darkHex: 'var(--nc-content-purple-medium)',
          }
      }
      return { icon: iconMap.cellLookup }
    case UITypes.Rollup:
      switch ((relationColumn?.colOptions as LinkToAnotherRecordType)?.type) {
        case RelationTypes.MANY_TO_MANY:
          return { icon: iconMap.cellRollup, color: 'text-pink-500', hex: '#FC3AC6' }
        case RelationTypes.HAS_MANY:
          return { icon: iconMap.cellRollup, color: 'text-orange-500', hex: '#FA8231' }
        case RelationTypes.BELONGS_TO:
          return { icon: iconMap.cellRollup, color: 'text-blue-500', hex: '#36BFFF' }
        case RelationTypes.ONE_TO_ONE:
          return {
            icon: iconMap.cellRollup,
            color: 'text-purple-500 dark:text-nc-content-purple-medium',
            hex: '#7D26CD',
            darkHex: 'var(--nc-content-purple-medium)',
          }
      }
      return { icon: iconMap.cellRollup }
    case UITypes.Count:
      return { icon: CountIcon }
    case UITypes.CreatedTime:
    case UITypes.LastModifiedTime:
      return { icon: iconMap.cellSystemDate }
    case UITypes.CreatedBy:
    case UITypes.LastModifiedBy:
      return { icon: iconMap.cellSystemUser }
  }

  return { icon: iconMap.cellSystemText }
}

export default defineComponent({
  name: 'VirtualCellIcon',
  props: {
    columnMeta: {
      type: Object as PropType<ColumnType>,
      required: false,
    },
    /**
     * Windicss color class
     */
    color: {
      type: String,
      required: false,
    },
  },
  setup(props) {
    const { columnMeta, color: defaultColor } = toRefs(props)

    const injectedColumn = inject(ColumnInj, columnMeta) as Ref<ColumnType & { colOptions: LookupType | RollupType }>

    const column = computed(() => columnMeta.value ?? injectedColumn.value)

    const { metasWithIdAsKey } = useMetas()

    let relationColumn: ColumnType

    return () => {
      if (!column.value) return null

      if (column && column.value) {
        if (isLookup(column.value) || isRollup(column.value)) {
          // metas are keyed `baseId:tableId`; table ids are unique, so match by id
          relationColumn = metasWithIdAsKey.value[column.value.fk_model_id!]?.columns?.find(
            (c) => c.id === column.value?.colOptions?.fk_relation_column_id,
          ) as ColumnType
        }
      }

      const { icon: Icon, color } = renderIcon(column.value, relationColumn)

      return h(Icon, { class: `${color || defaultColor.value || ''} mx-1 flex-none nc-virtual-cell-icon` })
    }
  },
})
