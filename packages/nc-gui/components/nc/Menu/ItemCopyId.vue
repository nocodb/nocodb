<script lang="ts" setup>
interface Props {
  id?: string
  tooltip?: string
  label?: string
}

const props = withDefaults(defineProps<Props>(), {})

const { id } = toRefs(props)

const { copy } = useCopy()

const isCopied = ref<boolean>(false)

let copiedTimeoutId: any

const onClickCopy = async () => {
  if (copiedTimeoutId) {
    clearTimeout(copiedTimeoutId)
  }

  if (!id.value) return

  try {
    await copy(id.value)

    isCopied.value = true

    copiedTimeoutId = setTimeout(() => {
      isCopied.value = false
      clearTimeout(copiedTimeoutId)
    }, 3000)
  } catch (e: any) {
    message.error(e.message)
  }
}
</script>

<template>
  <div class="w-full">
    <NcTooltip
      :attrs="{
        class: 'w-full',
      }"
      placement="top"
      :disabled="!tooltip && !$slots.tooltip"
    >
      <template #title>
        <slot v-if="$slots.tooltip" name="tooltip"></slot>
        <template v-else>
          {{ tooltip }}
        </template>
      </template>

      <div
        class="flex flex-row justify-between items-center w-[calc(100%_-_8px)] pl-2 pr-1 py-1 mx-1 rounded-md hover:bg-nc-bg-gray-light cursor-pointer group"
        @click.stop="onClickCopy"
      >
        <div class="w-full flex flex-row justify-between items-center gap-x-2 text-xs">
          <div class="flex flex-row text-nc-content-gray-muted text-xs items-baseline gap-x-1 font-row whitespace-nowrap">
            <slot v-if="$slots.label" name="label"></slot>
            <template v-else-if="label">
              {{ label }}
            </template>
            <template v-else>
              {{ id }}
            </template>
          </div>
          <NcButton
            size="xsmall"
            type="text"
            class="!text-nc-content-gray-muted group-hover:!text-nc-content-gray group-hover:!bg-transparent"
          >
            <div class="flex *:flex-none relative h-3.5 w-3.5">
              <Transition name="icon-fade" :duration="200">
                <GeneralIcon v-if="isCopied" icon="check" class="h-3.5 w-3.5 opacity-80" />
                <GeneralIcon v-else icon="copy" class="h-3.5 w-3.5 opacity-80" />
              </Transition>
            </div>
          </NcButton>
        </div>
      </div>
    </NcTooltip>
  </div>
</template>
