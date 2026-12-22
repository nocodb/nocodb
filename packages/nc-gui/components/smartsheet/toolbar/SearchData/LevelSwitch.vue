<script lang="ts" setup>
interface LevelOption {
  id: string
  title: string
}

const props = defineProps<{
  levels: LevelOption[]
  selectedId?: string
}>()

const emits = defineEmits<{ select: [string] }>()

const { isMobileMode } = useGlobal()
</script>

<template>
  <div
    role="radiogroup"
    :aria-label="$t('labels.searchLevel')"
    class="nc-search-level-switch flex gap-0.5"
    :class="isMobileMode ? 'p-[3px] rounded-[10px]' : 'p-0.5 rounded-lg'"
    data-testid="nc-search-level-switch"
  >
    <button
      v-for="level in props.levels"
      :key="level.id"
      type="button"
      role="radio"
      :aria-checked="level.id === props.selectedId"
      class="nc-search-level-option flex-[1_1_0] min-w-0 flex items-center justify-center px-2"
      :class="[
        isMobileMode ? 'h-[38px] text-sm rounded-lg' : 'h-7 text-bodySm rounded-md',
        { 'nc-search-level-option-selected': level.id === props.selectedId },
      ]"
      :data-testid="`nc-search-level-option-${level.title}`"
      @mousedown.prevent
      @click="emits('select', level.id)"
    >
      <NcTooltip show-on-truncate-only hide-on-click class="w-full text-center truncate">
        <template #title>{{ level.title }}</template>
        {{ level.title }}
      </NcTooltip>
    </button>
  </div>
</template>

<style lang="scss" scoped>
.nc-search-level-switch {
  background: var(--nc-bg-gray-light);
}

.nc-search-level-option {
  @apply font-semibold cursor-pointer select-none text-nc-content-gray-subtle transition-colors;

  &:hover:not(.nc-search-level-option-selected) {
    @apply text-nc-content-gray;
  }

  &.nc-search-level-option-selected {
    @apply text-nc-content-brand;
    background: var(--nc-bg-default);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
  }

  &:focus-visible {
    @apply outline-none ring-2 ring-nc-border-brand;
  }
}
</style>
