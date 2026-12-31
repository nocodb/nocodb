<script setup lang="ts">
import { ClientType, DATE_RANGE_SUB_OP, SqlUiFactory, UITypes, getRollupResultUidt, isDateType } from 'nocodb-sdk'
import type { ColumnType, ColumnTypeForFilter } from 'nocodb-sdk'
import SingleSelect from '~/components/cell/SingleSelect/index.vue'
import MultiSelect from '~/components/cell/MultiSelect/index.vue'
import DatePicker from '~/components/cell/Date/index.vue'
import YearPicker from '~/components/cell/Year/index.vue'
import TimePicker from '~/components/cell/Time/index.vue'
import Rating from '~/components/cell/Rating/index.vue'
import Duration from '~/components/cell/Duration/index.vue'
import Percent from '~/components/cell/Percent/index.vue'
import Currency from '~/components/cell/Currency/index.vue'
import Decimal from '~/components/cell/Decimal/index.vue'
import Integer from '~/components/cell/Integer/index.vue'
import Float from '~/components/cell/Float/index.vue'
import Text from '~/components/cell/Text/index.vue'
import User from '~/components/cell/User/index.vue'
import DateRangeInput from '~/components/smartsheet/toolbar/Filter/DateRangeInput.vue'

interface Props {
  // column could be possibly undefined when the filter is created
  column?: ColumnTypeForFilter
  filter: Filter
  disabled?: boolean
  dbClientType?: ClientType
}

interface Emits {
  (event: 'updateFilterValue', model: any): void
}

const props = defineProps<Props>()

const emit = defineEmits<Emits>()

// a rollup takes the value input of its result type; a lookup filtering as a date, the looked-up field's date input
const column = computed(() => {
  const { btLookupColumn, filterUidt } = props.column ?? {}
  if (btLookupColumn && filterUidt && isDateType(filterUidt)) return { ...btLookupColumn, uidt: filterUidt }
  const resultUidt = getRollupResultUidt(props.column)
  return resultUidt ? { ...props.column, uidt: resultUidt } : props.column
})

const editEnabled = computed(() => !props.disabled)

const readOnly = ref(props.filter.readOnly || props.disabled)

provide(ColumnInj, column)

// Cell components reset edit mode on blur, but a filter input must stay editable.
// A writable computed with a no-op setter swallows those writes; `readonly()` would
// make every blur log "Set operation on key 'value' failed: target is readonly".
provide(
  EditModeInj,
  computed({
    get: () => editEnabled.value,
    set: () => {},
  }),
)

provide(ReadonlyInj, readOnly)

const checkTypeFunctions: Record<string, (column: ColumnType, abstractType?: string) => boolean> = {
  isSingleSelect,
  isMultiSelect,
  isDate,
  isYear,
  isDateTime,
  isTime,
  isRating,
  isDuration,
  isPercent,
  isCurrency,
  isDecimal,
  isReadonlyDateTime,
  isInt,
  isFloat,
  isTextArea,
  isLinks: (col: ColumnType) => col.uidt === UITypes.Links,
  isUser,
  isReadonlyUser,
}

type FilterUIType = keyof typeof checkTypeFunctions

const dbClientType = computed(() => props.dbClientType ?? ClientType.PG)

const sqlUi = computed(() => dbClientType.value && SqlUiFactory.create({ client: dbClientType.value }))
const abstractType = computed(() => column.value && sqlUi.value?.getAbstractType(column.value))

const checkType = (filterUIType: FilterUIType) => {
  const checkTypeFunction = checkTypeFunctions[filterUIType]

  if (!column.value || !checkTypeFunction) {
    return false
  }

  return checkTypeFunction(column.value, abstractType.value)
}

const filterInput = computed({
  get: () => {
    return props.filter.value
  },
  set: (value) => {
    emit('updateFilterValue', value)
  },
})

const isDateRange = computed(() => props.filter.comparison_sub_op === DATE_RANGE_SUB_OP)

const booleanOptions = [
  { value: true, label: 'true' },
  { value: false, label: 'false' },
  { value: null, label: 'unset' },
]

const renderSingleSelect = (op: string) => {
  // use MultiSelect for SingleSelect columns for anyof / nanyof filters
  if (['anyof', 'nanyof'].includes(op)) {
    return MultiSelect
  }
  return SingleSelect
}

const renderDateFilterInput = (sub_op: string) => {
  if (
    [
      'daysAgo',
      'daysFromNow',
      'pastNumberOfDays',
      'nextNumberOfDays',
      'hoursAgo',
      'hoursFromNow',
      'minutesAgo',
      'minutesFromNow',
      'pastNumberOfHours',
      'nextNumberOfHours',
      'pastNumberOfMinutes',
      'nextNumberOfMinutes',
    ].includes(sub_op)
  ) {
    return Decimal
  }
  return DatePicker
}

const componentMap: Partial<Record<FilterUIType, any>> = computed(() => {
  return {
    isSingleSelect: renderSingleSelect(props.filter.comparison_op!),
    isMultiSelect: MultiSelect,
    isDate: renderDateFilterInput(props.filter.comparison_sub_op!),
    isYear: YearPicker,
    isDateTime: renderDateFilterInput(props.filter.comparison_sub_op!),
    isReadonlyDateTime: renderDateFilterInput(props.filter.comparison_sub_op!),
    isTime: TimePicker,
    isRating: Rating,
    isDuration: Duration,
    isPercent: Percent,
    isCurrency: Currency,
    isDecimal: Decimal,
    isInt: Integer,
    isFloat: Float,
    isLinks: Integer,
    isUser: User,
    isReadonlyUser: User,
  }
})

const filterUIType = computed(() => {
  return Object.keys(componentMap.value).find((key) => checkType(key as FilterUIType))
})

const componentProps = computed(() => {
  switch (filterUIType.value) {
    case 'isSingleSelect':
    case 'isMultiSelect': {
      return { disableOptionCreation: true, showReadonlyField: props.filter?.readOnly || props?.disabled }
    }
    case 'isPercent':
    case 'isDecimal':
    case 'isFloat':
    case 'isLinks':
    case 'isInt': {
      return { class: 'h-[32px]', showReadonlyField: props.filter?.readOnly || props?.disabled }
    }
    case 'isDuration': {
      return { showValidationError: false, showReadonlyField: props.filter?.readOnly || props?.disabled }
    }
    case 'isUser': {
      return { forceMulti: true, showReadonlyField: props.filter?.readOnly || props?.disabled }
    }
    case 'isReadonlyUser': {
      if (['anyof', 'nanyof'].includes(props.filter.comparison_op!)) {
        return { forceMulti: true, showReadonlyField: props.filter?.readOnly || props?.disabled }
      }
      return {}
    }
    case 'isCurrency': {
      return { hidePrefix: true, showReadonlyField: props.filter?.readOnly || props?.disabled }
    }
    case 'isRating': {
      return {
        style: {
          minWidth: `${(column.value?.meta?.max || 5) * 19}px`,
        },
        showReadonlyField: props.filter?.readOnly || props?.disabled,
      }
    }
    default: {
      return { showReadonlyField: props.filter?.readOnly || props?.disabled }
    }
  }
})

const hasExtraPadding = computed(() => {
  return (
    column.value &&
    (column.value?.uidt === UITypes.Links ||
      isInt(column.value, abstractType) ||
      isDate(column.value, abstractType) ||
      isDateTime(column.value, abstractType) ||
      isTime(column.value, abstractType) ||
      isYear(column.value, abstractType))
  )
})

const isInputBoxOnFocus = ref(false)

// provide the following to override the default behavior and enable input fields like in form
provide(ActiveCellInj, ref(true))
provide(IsFormInj, ref(true))

const isSingleOrMultiSelect = computed(() => {
  return filterUIType.value === 'isSingleSelect' || filterUIType.value === 'isMultiSelect'
})
</script>

<template>
  <NcSelectBase
    v-if="column && isBoolean(column, abstractType)"
    v-model:value="filterInput"
    :disabled="filter.readOnly || disabled"
    :options="booleanOptions"
  />
  <div
    v-else
    class="bg-nc-bg-default border-1 flex flex-grow min-h-4 h-full px-1 items-center nc-filter-input-wrapper !rounded-lg"
    :class="{
      'px-2': hasExtraPadding,
      'border-nc-border-brand': isInputBoxOnFocus,
      '!max-w-100': isSingleOrMultiSelect,
      '!min-w-60': isDateRange,
    }"
    @mouseup.stop
  >
    <DateRangeInput
      v-if="isDateRange"
      :model-value="filter.value"
      :column="column"
      :disabled="disabled"
      :read-only="filter.readOnly"
      @update:model-value="emit('updateFilterValue', $event)"
      @focus="isInputBoxOnFocus = true"
      @blur="isInputBoxOnFocus = false"
    />
    <component
      :is="filterUIType ? componentMap[filterUIType] : Text"
      v-else
      v-model="filterInput"
      :disabled="filter.readOnly || disabled"
      :placeholder="$t('placeholder.enterAValue')"
      :column="column"
      class="flex !rounded-lg"
      :class="{
        'text-nc-content-gray-muted pointer-events-none': disabled,
      }"
      v-bind="componentProps"
      location="filter"
      @focus="isInputBoxOnFocus = true"
      @blur="isInputBoxOnFocus = false"
    />
  </div>
</template>

<style lang="scss" scoped>
:deep(input) {
  @apply py-1.5;
}

:deep(.ant-picker) {
  @apply !py-0;
}

:deep(.nc-cell-field) {
  @apply flex items-center;
}
</style>
