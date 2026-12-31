<script lang="ts" setup>
import { computed } from 'vue'
import { useVModel } from '@vueuse/core'
import dayjs from 'dayjs'
import { jalaliWeekdaysShort } from 'nocodb-sdk'
import GeneralIcon from './lib/Icon.vue'
import NcButton from './Button.vue'
import NcTooltip from './Tooltip.vue'
import { useNcUiApp } from './lib/app'
import { iconMap } from './lib/icons'
import { isSameJalaliMonth, jalaliAddMonths, jalaliStartOfMonth } from './lib/jalaliUtils'

interface Props {
  size?: 'medium'
  selectedDate?: dayjs.Dayjs | null
  pageDate?: dayjs.Dayjs
  activeDates?: Array<dayjs.Dayjs>
  isMondayFirst?: boolean
  isWeekPicker?: boolean
  hideCalendar?: boolean
  selectedWeek?: {
    start: dayjs.Dayjs
    end: dayjs.Dayjs
  } | null
  isCellInputField?: boolean
  pickerType?: 'date' | 'time' | 'year' | 'month'
  showCurrentDateOption?: boolean | 'disabled'
  timezone?: string
  header?: 'v1' | 'v2'
  isJalali?: boolean
  disabledDate?: (date: dayjs.Dayjs) => boolean
}

const props = withDefaults(defineProps<Props>(), {
  size: 'medium',
  selectedDate: null,
  isMondayFirst: true,
  pageDate: () => dayjs(),
  isWeekPicker: false,
  activeDates: () => [] as Array<dayjs.Dayjs>,
  selectedWeek: null,
  hideCalendar: false,
  isCellInputField: false,
  pickerType: 'date',
  header: 'v1',
  isJalali: false,
})
const emit = defineEmits(['update:selectedDate', 'update:pageDate', 'update:selectedWeek', 'update:pickerType', 'currentDate'])
// Page date is the date we use to manage which month/date that is currently being displayed
const pageDate = useVModel(props, 'pageDate', emit)

const selectedDate = useVModel(props, 'selectedDate', emit)

const activeDates = useVModel(props, 'activeDates', emit)

const selectedWeek = useVModel(props, 'selectedWeek', emit)

const pickerType = useVModel(props, 'pickerType', emit)

const timezoneDayjs = computed(() => {
  return useNcUiApp().withTimezone(props.timezone)
})

// Jalali week starts on Saturday; days are laid out starting from that day.
const weekStartDay = computed(() => (props.isJalali ? 6 : props.isMondayFirst ? 1 : 0))

const days = computed(() => {
  if (props.isJalali) {
    return jalaliWeekdaysShort
  }
  if (props.isMondayFirst) {
    return ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
  } else {
    return ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
  }
})

const currentMonthYear = computed(() => {
  return timezoneDayjs.value.dayjsTz(pageDate.value).format(props.isJalali ? 'jMMMM jYYYY' : 'MMMM YYYY')
})

const currentMonth = computed(() => {
  return timezoneDayjs.value.dayjsTz(pageDate.value).format(props.isJalali ? 'jMMMM' : 'MMMM')
})

const currentYear = computed(() => {
  return timezoneDayjs.value.dayjsTz(pageDate.value).format(props.isJalali ? 'jYYYY' : 'YYYY')
})

const selectWeek = (date: dayjs.Dayjs) => {
  const startDate = date.startOf('week')
  const newWeek = {
    start: startDate,
    // startOf and endOf dayjs is bugged with timezone
    end: timezoneDayjs.value.dayjsTz(startDate.add(6, 'day')),
  }
  selectedWeek.value = newWeek
  emit('update:selectedWeek', newWeek)
}

// Generates all dates should be displayed in the calendar
// Includes all blank days at the start and end of the month
const dates = computed(() => {
  // startOf and endOf dayjs is bugged with timezone
  const startOfMonth = timezoneDayjs.value.timezonize(
    props.isJalali ? jalaliStartOfMonth(pageDate.value) : pageDate.value.startOf('month'),
  )
  const dayOffset = weekStartDay.value
  const firstDayOfWeek = startOfMonth.day()
  const startDay = startOfMonth.subtract((firstDayOfWeek - dayOffset + 7) % 7, 'day')

  const datesArray = []
  for (let i = 0; i < 42; i++) {
    datesArray.push(startDay.add(i, 'day'))
  }

  return datesArray
})

// Check if the date is in the selected week
const isDateInSelectedWeek = (date: dayjs.Dayjs) => {
  if (!selectedWeek.value) return false
  return date.isBetween(selectedWeek.value.start, selectedWeek.value.end, 'day', '[]')
}

// Used to check if two dates are the same
const isSameDate = (date1: dayjs.Dayjs, date2: dayjs.Dayjs) => {
  if (!date1 || !date2) return false
  return date1.isSame(date2, 'day')
}

// Used in DatePicker for checking if the date is currently selected
const isSelectedDate = (dObj: dayjs.Dayjs) => {
  if (!selectedDate.value) return false
  const propDate = timezoneDayjs.value.dayjsTz(selectedDate.value)
  return props.selectedDate ? isSameDate(propDate, dObj) : false
}

const isDayInPagedMonth = (date: dayjs.Dayjs) => {
  if (props.isJalali) {
    return isSameJalaliMonth(date, timezoneDayjs.value.dayjsTz(pageDate.value))
  }
  return date.month() === timezoneDayjs.value.dayjsTz(pageDate.value).month()
}

// Since we are using the same component for week picker and date picker we need to handle the date selection differently
const handleSelectDate = (date: dayjs.Dayjs) => {
  if (props.disabledDate?.(date)) return

  if (props.isWeekPicker) {
    selectWeek(date)
  } else if (props.isCellInputField) {
    selectedDate.value = date
    emit('update:selectedDate', date)
  } else {
    if (!isDayInPagedMonth(date)) {
      pageDate.value = date
      emit('update:pageDate', date)
    }
    selectedDate.value = date
    emit('update:selectedDate', date)
  }
}

// Compared as a day, like the dates in the grid
const isTodayDisabled = computed(() => !!props.disabledDate?.(timezoneDayjs.value.dayjsTz().startOf('day')))

// Used to check if a date is in the current month
const isDateInCurrentMonth = (date: dayjs.Dayjs) => {
  if (props.isJalali) {
    return isSameJalaliMonth(date, timezoneDayjs.value.dayjsTz(pageDate.value))
  }
  return date.month() === timezoneDayjs.value.dayjsTz(pageDate.value).month()
}

// Used to Check if an event is in the date
const isActiveDate = (date: dayjs.Dayjs) => {
  return activeDates.value.some((d) => isSameDate(d, date))
}

// Paginate the calendar
const paginate = (action: 'next' | 'prev') => {
  let newDate = timezoneDayjs.value.dayjsTz(pageDate.value)
  const delta = action === 'next' ? 1 : -1
  if (props.isJalali) {
    newDate = jalaliAddMonths(newDate, delta)
  } else {
    newDate = newDate.add(delta, 'month')
  }
  pageDate.value = newDate
  emit('update:pageDate', newDate)
}
</script>

<template>
  <div class="flex flex-col">
    <div
      class="flex justify-between border-b-1 nc-date-week-header items-center box-border"
      :class="{
        'px-2 py-1 h-10': isCellInputField,
        'px-3 py-2': !isCellInputField,
      }"
    >
      <template v-if="header === 'v1'">
        <NcTooltip hide-on-click>
          <NcButton class="!border-0" size="small" type="text" @click="paginate('prev')">
            <component :is="iconMap.arrowLeft" class="h-4 w-4" />
          </NcButton>
          <template #title>
            <span>{{ $t('labels.previous') }}</span>
          </template>
        </NcTooltip>

        <div v-if="isCellInputField" class="text-nc-content-gray-subtle text-sm font-semibold">
          <span class="nc-month-picker-btn cursor-pointer hover:text-nc-content-brand" @click="pickerType = 'month'">{{
            currentMonth
          }}</span>
          {{ ' ' }}
          <span class="nc-year-picker-btn cursor-pointer hover:text-nc-content-brand" @click="pickerType = 'year'">{{
            currentYear
          }}</span>
        </div>
        <span v-else class="text-nc-content-gray-subtle text-sm font-semibold">{{ currentMonthYear }}</span>

        <NcTooltip hide-on-click>
          <NcButton class="!border-0" data-testid="nc-calendar-next-btn" size="small" type="text" @click="paginate('next')">
            <component :is="iconMap.arrowRight" class="h-4 w-4" />
          </NcButton>
          <template #title>
            <span>{{ $t('labels.next') }}</span>
          </template>
        </NcTooltip>
      </template>
      <template v-else>
        <div class="text-nc-content-gray-subtle text-sm font-semibold">
          <span class="px-1 font-bold leading-6 text-sm text-nc-content-gray-subtle py-2">
            {{ currentMonthYear }}
          </span>
        </div>

        <div class="flex items-center justify-center">
          <NcTooltip hide-on-click>
            <NcButton class="!border-0" size="small" type="text" @click="paginate('prev')">
              <GeneralIcon icon="ncChevronLeft" class="h-4 w-4" />
            </NcButton>
            <template #title>
              <span>{{ $t('labels.previous') }}</span>
            </template>
          </NcTooltip>
          <NcTooltip hide-on-click>
            <NcButton class="!border-0" data-testid="nc-calendar-next-btn" size="small" type="text" @click="paginate('next')">
              <GeneralIcon icon="ncChevronRight" class="h-4 w-4" />
            </NcButton>
            <template #title>
              <span>{{ $t('labels.next') }}</span>
            </template>
          </NcTooltip>
        </div>
      </template>
    </div>
    <div v-if="!hideCalendar" class="max-w-[320px] rounded-xl">
      <div class="py-1 px-2.5 h-10">
        <div
          class="flex justify-between gap-1"
          :class="{
            'border-b-1 border-nc-border-gray-medium ': isCellInputField,
          }"
        >
          <span
            v-for="(day, index) in days"
            :key="index"
            data-testid="nc-date-week-day"
            class="flex w-8 h-8 items-center font-normal justify-center text-nc-content-gray-muted"
            >{{ day }}</span
          >
        </div>
      </div>
      <div
        class="grid gap-x-1 gap-y-0.25 py-1 nc-date-week-grid-wrapper grid-cols-7"
        :class="{
          'px-2': isCellInputField,
          'px-2.5': !isCellInputField,
        }"
      >
        <span
          v-for="(date, index) in dates"
          :key="index"
          :class="{
            'rounded-lg': !isWeekPicker && !isCellInputField,
            'border-1 ': isSelectedDate(date) && !isWeekPicker && isDayInPagedMonth(date),
            'bg-nc-bg-gray-medium !font-bold':
              isSelectedDate(date) && !isWeekPicker && isDayInPagedMonth(date) && !isCellInputField,
            'bg-nc-bg-gray-dark !font-medium':
              isSelectedDate(date) && !isWeekPicker && isDayInPagedMonth(date) && isCellInputField,
            'hover:border-1 hover:border-nc-border-gray-medium hover:bg-nc-bg-gray-light': !isSelectedDate(date) && !isWeekPicker,
            'nc-selected-week !font-semibold z-1': isDateInSelectedWeek(date) && isWeekPicker,
            'border-none': isWeekPicker,
            'border-transparent': !isWeekPicker,
            'text-nc-content-gray-disabled': !isDateInCurrentMonth(date),
            'text-nc-content-gray-subtle': isDateInCurrentMonth(date) && !isSameDate(date, timezoneDayjs.dayjsTz()),
            'opacity-40 !cursor-not-allowed': disabledDate?.(date),
            'nc-selected-week-start': isSameDate(date, selectedWeek?.start as dayjs.Dayjs),
            'nc-selected-week-end': isSameDate(date, selectedWeek?.end as dayjs.Dayjs),
            'rounded-md text-nc-content-brand !font-semibold nc-calendar-today':
              isSameDate(date, timezoneDayjs.dayjsTz()) && isDateInCurrentMonth(date),
            'nc-date-item font-normal': isCellInputField,
            'font-medium': !isCellInputField,
            'rounded': !isWeekPicker && isCellInputField,
          }"
          class="px-1 h-8 w-8 py-1 relative transition border-1 flex leading-5 items-center cursor-pointer justify-center"
          data-testid="nc-calendar-date"
          :title="isCellInputField ? date.format(isJalali ? 'jYYYY-jMM-jDD' : 'YYYY-MM-DD') : undefined"
          @click="handleSelectDate(date)"
        >
          <span
            v-if="isActiveDate(date)"
            :class="{
              '!border-nc-base-white': isSelectedDate(date),
              '!border-nc-brand-50': isSameDate(date, timezoneDayjs.dayjsTz()),
            }"
            class="absolute top-1 transition right-1 h-1.5 w-1.5 z-2 border-1 rounded-full border-nc-base-white bg-nc-fill-primary"
          ></span>
          <span class="nc-date-item-inner z-2">
            {{ isJalali ? date.format('jD') : date.get('date') }}
          </span>
        </span>
      </div>
      <div v-if="isCellInputField" class="flex items-center justify-center px-2 pb-2 pt-1 gap-2">
        <NcButton
          class="nc-date-picker-now-btn !h-7"
          size="small"
          type="secondary"
          :disabled="isTodayDisabled"
          @click="handleSelectDate(timezoneDayjs.dayjsTz())"
        >
          <span class="text-small"> {{ $t('labels.today') }} </span>
        </NcButton>
        <NcTooltip v-if="showCurrentDateOption" :disabled="showCurrentDateOption !== 'disabled'">
          <template #title>
            {{ $t('tooltip.currentDateNotAvail') }}
          </template>
          <NcButton
            class="nc-date-picker-current-date-btn !h-7"
            size="small"
            type="secondary"
            :disabled="showCurrentDateOption === 'disabled'"
            @click="emit('currentDate')"
          >
            <span class="text-small"> {{ $t('labels.currentDate') }} </span>
          </NcButton>
        </NcTooltip>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.nc-selected-week {
  @apply relative transition-all;
}

.nc-selected-week:before {
  @apply absolute top-0 left-0 w-full h-full bg-nc-bg-gray-medium;
  content: '';
  width: 134%;
  height: 100%;
}

.nc-selected-week-start:before {
  @apply !border-l-1 !rounded-l-lg;
}

.nc-selected-week-end:before {
  width: 100%;
  @apply !border-r-1 !rounded-r-lg;
}
</style>
