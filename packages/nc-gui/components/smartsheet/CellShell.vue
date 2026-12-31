<script lang="ts" setup>
defineProps<{ cellClass?: unknown }>()
</script>

<template>
  <!-- Dynamic classes before the static ones, as SmartsheetCell always rendered them -->
  <div :class="cellClass" class="nc-cell w-full relative">
    <slot />
  </div>
</template>

<style lang="scss" scoped>
.nc-grid-numeric-cell-left {
  text-align: left;
  :deep(input) {
    text-align: left;
  }
}
.nc-grid-numeric-cell-right {
  text-align: right;
  :deep(input) {
    text-align: right;
  }
}

.nc-cell {
  @apply text-sm text-nc-content-gray-subtle2;
  font-weight: var(--nc-cell-font-weight, 400);

  :deep(.nc-cell-field),
  :deep(input),
  :deep(textarea),
  :deep(.nc-cell-field-link) {
    &:not(.ant-select-selection-search-input) {
      @apply !text-sm;
      font-weight: var(--nc-cell-font-weight, 400);
    }
  }

  :deep(input::placeholder),
  :deep(textarea::placeholder) {
    @apply text-nc-content-gray-muted;
    font-weight: 300;
  }

  &.nc-display-value-cell {
    @apply !text-nc-content-brand !font-medium;

    :deep(.nc-cell-field),
    :deep(input),
    :deep(textarea),
    :deep(.nc-cell-field-link) {
      @apply !text-nc-content-brand !font-medium;
    }
  }

  &.nc-cell-longtext {
    @apply leading-5;
  }

  :deep(.ant-picker-input) {
    @apply text-sm leading-4;
    font-weight: var(--nc-cell-font-weight, 400);

    input {
      @apply text-sm leading-4;
      font-weight: var(--nc-cell-font-weight, 400);
    }
  }

  :deep(.nc-cell-field) {
    @apply px-0;
  }

  &:has(.nc-currency-code) {
    @apply !py-0 !pl-0 flex items-stretch;
  }
}
</style>
