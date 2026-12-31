<template>
  <div
    class="nc-field-option-preview flex items-center justify-between gap-3 text-small leading-[18px] text-nc-content-gray-muted"
  >
    <span class="flex-none">{{ $t('labels.preview') }}</span>
    <span class="min-w-0 truncate font-medium text-nc-content-gray">
      <slot />
    </span>
  </div>
</template>
