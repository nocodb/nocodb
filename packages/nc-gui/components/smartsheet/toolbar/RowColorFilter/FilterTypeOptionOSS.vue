<script lang="ts" setup>
const buttonClass = 'flex-grow text-left content-center mx-1 py-2 px-2 rounded-md hover:bg-nc-bg-gray-light'
</script>

<template>
  <div
    class="bg-nc-bg-default w-[320px] h-[132px] flex flex-col rounded-lg overflow-hidden py-2 animate-animated animate-fadeIn"
    style="animation-duration: 0.3s"
  >
    <button type="button" :class="buttonClass">
      <div class="flex flex-col gap-1">
        <div class="flex gap-2 items-center">
          <GeneralIcon class="w-3.5 h-3.5 text-nc-content-gray-muted" icon="singleSelect" />
          <span class="text-small leading-5 font-row text-nc-content-gray">{{
            $t('objects.coloring.usingSingleSelectField')
          }}</span>
        </div>
        <div>
          <span class="text-bodySm text-nc-content-gray-muted ml-[22px]">
            {{ $t('objects.coloring.usingSingleSelectFieldDescription') }}
          </span>
        </div>
      </div>
    </button>
    <button type="button" :class="buttonClass">
      <div class="flex flex-col gap-1">
        <div class="flex gap-2 items-center">
          <GeneralIcon class="w-3.5 h-3.5 text-nc-content-gray-muted" icon="ncConditions" />
          <span class="text-small leading-5 font-row text-nc-content-gray">{{ $t('objects.coloring.usingConditions') }}</span>
        </div>
        <div>
          <span class="text-bodySm text-nc-content-gray-muted ml-[22px]">{{
            $t('objects.coloring.usingConditionsDescriptionOss')
          }}</span>
        </div>
      </div>
    </button>
  </div>
</template>
