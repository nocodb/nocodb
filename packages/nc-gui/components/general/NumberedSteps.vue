<script setup lang="ts">
defineProps<{ steps: string[] }>()
</script>

<template>
  <ol class="flex flex-col gap-2.5 list-none !m-0 !p-0">
    <li v-for="(step, i) of steps" :key="i" class="flex items-start gap-3 text-nc-content-gray">
      <span
        aria-hidden="true"
        class="flex-none flex items-center justify-center w-5 h-5 rounded-full bg-nc-bg-brand text-nc-content-brand text-tiny font-bold"
      >
        {{ i + 1 }}
      </span>
      <span class="min-w-0">{{ step }}</span>
    </li>
  </ol>
</template>
