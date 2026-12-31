<script setup lang="ts">
import type { HookType } from 'nocodb-sdk'

const props = defineProps<{
  modelValue: any
  selectedWebhook?: HookType
}>()

const emits = defineEmits<{
  'update:modelValue': (value: any) => void
  'update:selectedWebhook': (value: HookType) => void
}>()

const selectedWebhook = useVModel(props, 'selectedWebhook', emits)
const vModel = useVModel(props, 'modelValue', emits)

const { t } = useI18n()

const { isUIAllowed, environmentRestrictionReason } = useRoles()

const hookCreateReason = computed(() => environmentRestrictionReason('hookCreate'))

const isWebHookSelectionDropdownOpen = ref(false)

const webhooksStore = useWebhooksStore()

const { hooks } = toRefs(webhooksStore)

const manualHooks = computed(() => {
  return hooks.value.filter((hook) =>
    hook.version === 'v3' ? hook.operation?.includes('trigger') : hook.event === 'manual' && hook.active,
  )
})

const eventList = ref<Record<string, any>[]>([
  {
    text: [`${t('general.manual')} ${t('general.trigger')}`, `${t('general.manual')} ${t('general.trigger')}`],
    value: ['manual', 'trigger'],
  },
])

const { isWebhookCreateModalOpen } = useColumnCreateStoreOrThrow()

const isWebhookModal = ref(false)

const onClose = (hook: HookType) => {
  selectedWebhook.value = hook.id ? hook : undefined
  vModel.value.fk_webhook_id = hook.id
  isWebhookModal.value = false
  setTimeout(() => {
    isWebhookCreateModalOpen.value = false
  }, 500)
}

const newWebhook = () => {
  selectedWebhook.value = undefined
  isWebhookModal.value = true
  isWebhookCreateModalOpen.value = true
}

const editWebhook = () => {
  if (selectedWebhook.value) {
    isWebhookCreateModalOpen.value = true
    isWebhookModal.value = true
  }
}

const onSelectWebhook = (hook: HookType) => {
  vModel.value.fk_webhook_id = hook.id
  selectedWebhook.value = hook
  isWebHookSelectionDropdownOpen.value = false
  isWebhookModal.value = false
}

watch(isWebhookModal, (newVal) => {
  if (!newVal) {
    setTimeout(() => {
      isWebhookCreateModalOpen.value = false
    }, 500)
  }
})
</script>

<template>
  <NcFormItem>
    <div class="mb-2 text-nc-content-gray text-[13px] flex justify-between">
      {{ $t('labels.webhook') }}
      <a
        class="font-medium"
        href="https://nocodb.com/docs/product-docs/fields/field-types/custom-types/button#create-a-button-field"
        target="_blank"
      >
        {{ $t('title.docs') }}
      </a>
    </div>
    <div class="flex rounded-lg shadow-input">
      <NcDropdown v-model:visible="isWebHookSelectionDropdownOpen" :trigger="['click']">
        <template #overlay>
          <NcListWithSearch
            v-if="isWebHookSelectionDropdownOpen"
            :is-parent-open="isWebHookSelectionDropdownOpen"
            :search-input-placeholder="$t('title.searchWebhook')"
            :empty-text="$t('labels.noWebhooksYet')"
            :option-config="{ selectOptionEvent: ['c:actions:webhook'], optionClassName: '' }"
            :options="manualHooks"
            :selected-option-id="selectedWebhook?.id"
            disable-mascot
            class="max-h-72 max-w-85"
            filter-field="title"
            show-selected-option
            @selected="onSelectWebhook"
          >
            <template v-if="isUIAllowed('hookCreate') || !!hookCreateReason" #bottom>
              <NcTooltip :title="hookCreateReason ? $t(hookCreateReason) : ''" :disabled="!hookCreateReason">
                <div
                  class="flex items-center text-sm"
                  :class="
                    hookCreateReason ? 'text-nc-content-gray-muted cursor-not-allowed' : 'text-nc-content-brand cursor-pointer'
                  "
                  @click="!hookCreateReason && newWebhook()"
                >
                  <div class="w-full flex justify-between items-center gap-2 px-2 py-2 rounded-md hover:bg-nc-bg-gray-light">
                    {{ $t('general.create') }} {{ $t('objects.webhook').toLowerCase() }}
                    <GeneralIcon icon="plus" class="flex-none" />
                  </div>
                </div>
              </NcTooltip>
            </template>
          </NcListWithSearch>
        </template>
        <div
          :class="{
            'nc-button-style-dropdown shadow-dropdown-open remove-right-shadow': isWebHookSelectionDropdownOpen,
          }"
          class="nc-button-webhook-select border-r-0 flex items-center justify-center border-1 h-8 pl-[11px] pr-2.5 rtl:pl-2.5 rtl:pr-[11px] border-nc-border-gray-medium hover:border-nc-border-gray-dark !w-full transition-all cursor-pointer !rounded-l-lg"
        >
          <div class="flex w-full items-center gap-2">
            <div :key="selectedWebhook?.id" class="flex items-center truncate text-ellipsis w-full gap-1 text-nc-content-gray">
              <NcTooltip
                :class="{
                  'text-nc-content-gray-muted': !selectedWebhook?.title,
                }"
                class="truncate max-w-full"
                show-on-truncate-only
              >
                <template #title>
                  {{ !selectedWebhook?.title ? $t('labels.selectAWebhook') : selectedWebhook?.title }}
                </template>
                {{ !selectedWebhook?.title ? $t('labels.selectAWebhook') : selectedWebhook?.title }}
              </NcTooltip>
            </div>
            <GeneralIcon
              icon="arrowDown"
              :class="{
                'transform rotate-180': isWebHookSelectionDropdownOpen,
              }"
              class="nc-select-arrow transition-transform"
            />
          </div>
        </div>
      </NcDropdown>
      <NcButton
        size="small"
        type="secondary"
        :shadow="false"
        class="!rounded-l-none border-l-nc-border-gray-medium hover:!bg-nc-bg-default nc-button-style-dropdown"
        :class="{
          'nc-button-style-dropdown shadow-dropdown-open remove-left-shadow': isWebHookSelectionDropdownOpen,
        }"
        @click="editWebhook"
      >
        <GeneralIcon
          :class="{
            'text-nc-content-gray-disabled': !selectedWebhook,
            'text-nc-content-gray-subtle': selectedWebhook,
          }"
          icon="ncEdit"
        />
      </NcButton>
    </div>
  </NcFormItem>

  <Webhook
    v-if="isWebhookModal"
    v-model:value="isWebhookModal"
    :hook="selectedWebhook"
    :event-list="eventList"
    @close="onClose"
  />
</template>

<style scoped lang="scss">
.shadow-dropdown-open {
  @apply transition-all duration-300;

  &:not(:focus-within) {
    box-shadow: var(--nc-shadow-input-hover);
  }
}

.nc-list-with-search {
  @apply w-full;
}

.remove-right-shadow {
  clip-path: inset(-2px 0px -2px -2px) !important;
}

.remove-left-shadow {
  clip-path: inset(-2px -2px -2px 0px) !important;
}
</style>
