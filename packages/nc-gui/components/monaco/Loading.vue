<script setup lang="ts">
interface Props {
  height?: string
}

withDefaults(defineProps<Props>(), {
  height: 'h-full',
})
</script>

<template>
  <div class="w-full flex items-center justify-center bg-nc-bg-gray-extralight" :class="[height]">
    <div class="text-center">
      <GeneralLoader size="xlarge" />
      <div class="mt-4 text-nc-content-gray-subtle2">{{ $t('msg.info.loadingMonacoEditor') }}</div>
    </div>
  </div>
</template>
