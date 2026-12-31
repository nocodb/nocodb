<script lang="ts" setup>
import { UITypes, ncIsArray } from 'nocodb-sdk'
import type { ColumnType, SelectOptionsType, TableType } from 'nocodb-sdk'

/** A value as the grid draws it, in the light theme whatever theme they use. */
interface Props {
  column: ColumnType
  value: unknown
  table?: TableType
}

const props = defineProps<Props>()

const MAX_FILES = 4

const { getColor } = useTheme()

/** A value that can't be drawn leaves its cell empty; it must not end the build. */
const isBroken = ref(false)

const isEmpty = computed(() => props.value === null || props.value === undefined || props.value === '')

const checkbox = computed(() => {
  const { checked, unchecked } = extractCheckboxIcon(props.column.meta as any)
  const isChecked = !!props.value && !['0', 'false'].includes(String(props.value))

  return { isChecked, icon: getMdiIcon(isChecked ? checked : unchecked), color: parseProp(props.column.meta).color }
})

const rating = computed(() => {
  const { full, empty } = extractRatingIcon(props.column.meta as any)
  const { max = 5, color = '#fcb401' } = parseProp(props.column.meta)

  return { max: Number(max), color, full: getMdiIcon(full), empty: getMdiIcon(empty) }
})

const chips = computed(() => {
  const options = (props.column.colOptions as SelectOptionsType | undefined)?.options ?? []
  const titles =
    props.column.uidt === UITypes.MultiSelect && !ncIsArray(props.value) ? String(props.value).split(',') : [props.value].flat()

  return titles.map((title) => {
    const color = options.find((option) => option.title === title)?.color ?? undefined

    return {
      title,
      style: {
        background: getSelectTypeFieldOptionBgColor({ color, isDark: false }),
        color: color ? getSelectTypeFieldOptionTextColor({ color, isDark: false, getColor }) : undefined,
      },
    }
  })
})

const files = computed<Record<string, any>[]>(() => {
  const list = ncIsArray(props.value) ? props.value : parseProp(props.value as string)

  return ncIsArray(list) ? list.slice(0, MAX_FILES) : []
})

onErrorCaptured(() => {
  isBroken.value = true

  return false
})
</script>

<template>
  <span class="nc-ob-cell">
    <template v-if="isBroken" />

    <component
      :is="checkbox.icon"
      v-else-if="column.uidt === UITypes.Checkbox"
      class="nc-ob-cell-check"
      :class="{ 'nc-ob-cell-off': !checkbox.isChecked }"
      :style="{ color: checkbox.color }"
    />

    <template v-else-if="isEmpty" />

    <template v-else-if="column.uidt === UITypes.SingleSelect || column.uidt === UITypes.MultiSelect">
      <span v-for="(chip, i) of chips" :key="i" class="nc-ob-cell-chip" :style="chip.style">{{ chip.title }}</span>
    </template>

    <template v-else-if="column.uidt === UITypes.Rating">
      <component
        :is="star <= Number(value) ? rating.full : rating.empty"
        v-for="star of rating.max"
        :key="star"
        :style="{ color: rating.color }"
      />
    </template>

    <template v-else-if="column.uidt === UITypes.Attachment">
      <span v-for="(file, i) of files" :key="i" class="nc-ob-cell-file">
        <LazyCellAttachmentPreviewThumbnail
          :attachment="file"
          thumbnail="tiny"
          image-class="!w-full !h-full"
          object-fit="cover"
          :icon-width="16"
          :icon-height="16"
        />
      </span>
    </template>

    <SmartsheetPlainCell v-else :column="column" :model-value="value" :meta="table" class="nc-ob-cell-text" />
  </span>
</template>

<style lang="scss" scoped>
.nc-ob-cell {
  display: flex;
  flex: 1;
  gap: 4px;
  align-items: center;
  min-width: 0;
  overflow: hidden;

  > svg {
    flex: none;
    width: 16px;
    height: 16px;
  }
}

.nc-ob-cell-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nc-ob-cell-check {
  margin: 0 auto;
}

.nc-ob-cell-off {
  opacity: 0.35;
}

.nc-ob-cell-chip {
  flex: 0 1 auto;
  min-width: 0;
  height: 22px;
  padding: 0 8px;
  overflow: hidden;
  font-weight: 500;
  line-height: 22px;
  text-overflow: ellipsis;
  white-space: nowrap;
  border-radius: 12px;
}

.nc-ob-cell-file {
  display: grid;
  flex: none;
  place-items: center;
  width: 24px;
  height: 24px;
  overflow: hidden;
  border-radius: 4px;
}
</style>
