<script setup lang="ts">
import dayjs from 'dayjs'
import { ColumnHelper, UITypes, dateFormats, jalaliDateFormats, timeFormats } from 'nocodb-sdk'
import { type TimeZone, getTimeZones } from '@vvo/tzdb'
import { timeFormatsObj } from '../../cell/DateTime/utils'

const props = defineProps<{
  value: any
}>()

const emit = defineEmits(['update:value'])

const vModel = useVModel(props, 'value', emit)

const { t } = useI18n()

const allDateFormats = [...dateFormats, ...jalaliDateFormats]

const { appInfo } = useGlobal()

const timezones = getTimeZones({ includeUtc: true }).sort((a, b) => a.name.localeCompare(b.name))
const browserTzName = Intl.DateTimeFormat().resolvedOptions().timeZone
const browserTz = timezones.find((tz) => isSameTimezone(tz.name, browserTzName))
const utcTz = timezones.find((tz) => tz.name === 'Etc/UTC')
const defaultSuggestedTzs = [browserTz, utcTz].filter((k) => k) as TimeZone[]

const priorityTzs = computed(() => {
  const otherPriorityTzs = []
  for (const tz of timezones) {
    if (
      browserTz?.countryCode === tz.countryCode &&
      !defaultSuggestedTzs.find((suggestedTz) => isSameTimezone(suggestedTz?.name, tz.name))
    ) {
      otherPriorityTzs.push(tz)
    }
  }
  return [...defaultSuggestedTzs, ...otherPriorityTzs]
})

const timezoneGroups = computed(() => [
  { label: t('labels.suggested'), zones: priorityTzs.value },
  { label: t('general.all'), zones: timezones },
])

// set default value
vModel.value.meta = {
  ...ColumnHelper.getColumnDefaultMeta(UITypes.DateTime),
  ...(vModel.value.meta || {}),
}

const isDisplayTimezone = computed({
  get: () => !!vModel.value.meta?.isDisplayTimezone,
  set: (value) => {
    if (!vModel.value.meta) vModel.value.meta = {}
    vModel.value.meta.isDisplayTimezone = value
  },
})

// One select replaces the "same time zone for everyone" toggle + picker: the viewer's
// local time is an option, any other choice pins that zone.
const LOCAL_TIMEZONE = '__viewer_local__'

const timezoneChoice = computed({
  get: () => (vModel.value.meta?.useSameTimezoneForAll && vModel.value.meta?.timezone) || LOCAL_TIMEZONE,
  set: (value: string) => {
    if (!vModel.value.meta) vModel.value.meta = {}
    const isLocal = !value || value === LOCAL_TIMEZONE
    vModel.value.meta.useSameTimezoneForAll = !isLocal
    vModel.value.meta.timezone = isLocal ? undefined : value
  },
})

// Examples are rendered against the current date/time so users see what each format produces
const today = dayjs()

// 12h/24h is folded into the time format: each base format in both clocks
const timeFormatOptions = [false, true].flatMap((is12hr) =>
  timeFormats.map((format) => ({
    key: `${format}|${is12hr ? 12 : 24}`,
    format,
    is12hr,
    token: is12hr ? timeFormatsObj[format as keyof typeof timeFormatsObj] ?? format : format,
  })),
)

const timeFormatKey = computed({
  get: () => `${vModel.value.meta.time_format}|${vModel.value.meta.is12hrFormat ? 12 : 24}`,
  set: (key: string) => {
    const option = timeFormatOptions.find((o) => o.key === key)
    if (!option) return
    vModel.value.meta.time_format = option.format
    vModel.value.meta.is12hrFormat = option.is12hr
  },
})

function formatDateExample(format: string) {
  return today.format(format)
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="grid grid-cols-2 gap-3">
      <NcFormItem :label="$t('labels.dateFormat')">
        <NcSelectBase
          v-model:value="vModel.meta.date_format"
          class="nc-date-select"
          dropdown-class-name="nc-dropdown-date-format nc-field-editor-menu"
          :dropdown-match-select-width="false"
          show-search
        >
          <template #suffixIcon>
            <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
          </template>

          <NcSelectOption v-for="(format, i) of allDateFormats" :key="i" :value="format">
            <div class="nc-format-row w-full min-w-[300px] flex items-center gap-2">
              <span class="nc-check-gutter flex-none w-4 h-4 flex items-center justify-center">
                <component
                  :is="iconMap.check"
                  v-if="vModel.meta.date_format === format"
                  id="nc-selected-item-icon"
                  class="text-nc-content-brand w-4 h-4"
                />
              </span>
              <span class="nc-format-example flex-1 min-w-0 truncate text-nc-content-gray">{{ formatDateExample(format) }}</span>
              <span class="nc-format-token flex-none">{{ format }}</span>
            </div>
          </NcSelectOption>
        </NcSelectBase>
      </NcFormItem>

      <NcFormItem :label="$t('labels.timeFormat')">
        <NcSelectBase
          v-model:value="timeFormatKey"
          class="nc-time-select"
          dropdown-class-name="nc-dropdown-time-format nc-field-editor-menu"
          :dropdown-match-select-width="false"
        >
          <template #suffixIcon>
            <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
          </template>

          <NcSelectOption v-for="option of timeFormatOptions" :key="option.key" :value="option.key">
            <div class="nc-format-row w-full min-w-[220px] flex items-center gap-2" :data-testid="`nc-time-${option.token}`">
              <span class="nc-check-gutter flex-none w-4 h-4 flex items-center justify-center">
                <component
                  :is="iconMap.check"
                  v-if="timeFormatKey === option.key"
                  id="nc-selected-item-icon"
                  class="text-nc-content-brand w-4 h-4"
                />
              </span>
              <span class="nc-format-example flex-1 min-w-0 truncate text-nc-content-gray">{{ today.format(option.token) }}</span>
              <span class="nc-format-token flex-none">{{ option.token }}</span>
            </div>
          </NcSelectOption>
        </NcSelectBase>
      </NcFormItem>
    </div>

    <template v-if="appInfo.ee">
      <NcFormItem :label="$t('labels.fieldEditor.timeZone')">
        <NcSelectBase
          v-model:value="timezoneChoice"
          show-search
          :filter-option="(input, option) => antSelectFilterOption(input, option, ['key', 'data-abbreviation'])"
          dropdown-class-name="nc-dropdown-timezone nc-field-editor-menu"
          class="nc-search-timezone"
        >
          <template #suffixIcon>
            <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
          </template>

          <NcSelectOption :key="$t('labels.fieldEditor.viewersLocalTime')" :value="LOCAL_TIMEZONE">
            <div class="flex gap-2 w-full justify-between items-center">
              <span>{{ $t('labels.fieldEditor.viewersLocalTime') }}</span>
              <component
                :is="iconMap.check"
                id="nc-selected-item-icon"
                class="text-nc-content-brand w-4 h-4"
                :class="{ invisible: timezoneChoice !== LOCAL_TIMEZONE }"
              />
            </div>
          </NcSelectOption>

          <NcSelectOptGroup v-for="group of timezoneGroups" :key="group.label" :label="group.label">
            <NcSelectOption
              v-for="timezone of group.zones"
              :key="`${group.label}-${timezone.name}`"
              :value="timezone.name"
              :data-abbreviation="timezone.abbreviation"
            >
              <div class="flex gap-2 w-full justify-between items-center">
                <span class="truncate">{{ timezone.name }}</span>
                <div class="flex-none flex items-center gap-2">
                  <span class="text-nc-content-gray-muted text-[13px]">
                    {{ timezone.abbreviation }}
                  </span>
                  <component
                    :is="iconMap.check"
                    id="nc-selected-item-icon"
                    class="text-nc-content-brand w-4 h-4"
                    :class="{ invisible: timezoneChoice !== timezone.name }"
                  />
                </div>
              </div>
            </NcSelectOption>
          </NcSelectOptGroup>
        </NcSelectBase>
      </NcFormItem>

      <SmartsheetColumnOptionToggle v-model:checked="isDisplayTimezone" :label="$t('labels.displayTimezone')" />
    </template>
  </div>
</template>

<style lang="scss" scoped>
// In the dropdown list the format token is plain muted text alongside the example
.nc-format-token {
  @apply text-nc-content-gray-muted text-captionSm font-mono;
}

// The closed selector reuses the selected option's markup: show the example only.
// The token stays in the dropdown rows, where there is room for it.
:deep(.ant-select-selection-item) {
  .nc-format-row {
    min-width: 0 !important;
  }

  .nc-check-gutter,
  .nc-format-token {
    display: none;
  }
}
</style>
