<script setup lang="ts">
interface Props {
  loading?: boolean
  isError?: boolean
  size?: 'small' | 'xsmall'
}

withDefaults(defineProps<Props>(), {
  loading: false,
  isError: false,
  size: 'small',
})
</script>

<template>
  <NcButton :size="size" type="text" :loading="loading">
    <template #icon>
      <GeneralIcon icon="ncAutoAwesome" class="text-nc-content-purple-medium h-4 w-4" />
    </template>
    <template #loadingIcon>
      <GeneralLoader class="!text-nc-content-purple-medium" size="regular" />
    </template>
    <span class="text-[13px] font-semibold">{{ isError ? $t('labels.fixFormula') : $t('labels.formulaHelper') }}</span>
  </NcButton>
</template>
