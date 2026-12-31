<script lang="ts" setup>
import { UITypes, UITypesName, UITypesSearchTerms, readonlyMetaAllowedTypes } from 'nocodb-sdk'

const props = defineProps<{
  options: typeof uiTypes
  extraIcons?: Record<string, string>
}>()

const emits = defineEmits<{ selected: [UITypes] }>()

const { options } = toRefs(props)

const { isMetaReadOnly } = useRoles()

const {
  showUpgradeToUseAiPromptField,
  showUpgradeToUseAiButtonField,
  showUpgradeToUseColourField,
  showUpgradeToUseUuidField,
  showUpgradeToUseAutoNumberField,
} = useEeConfig()

const { t, te } = useI18n()

const searchQuery = ref('')

const searchBasisInfoMap = ref<Record<string, string>>({})

const filteredOptions = computed(() => {
  searchBasisInfoMap.value = {}

  return (options.value || []).filter((c) => {
    // Step 1: apply default filter
    if (searchCompare([c.name, UITypesName[c.name], getUidtI18nName(c.name, t, te)], searchQuery.value)) return true

    // Step 2: apply search basis options
    return searchCompare([...(UITypesSearchTerms[c.name] || [])], searchQuery.value, (matchKeyword) => {
      if (!matchKeyword) return

      searchBasisInfoMap.value[c.name] = t('msg.matchedByKeyword', { matchKeyword })
    })
  })
})

const inputRef = ref()

const activeFieldIndex = ref(-1)

const isDisabledUIType = (type: UITypes) => {
  return isMetaReadOnly.value && !readonlyMetaAllowedTypes.includes(type)
}

const onClick = (uidt: UITypes) => {
  if (!uidt || isDisabledUIType(uidt)) return

  if (uidt === AIPrompt && showUpgradeToUseAiPromptField({ triggerSource: 'field-menu-ai-prompt' })) {
    return
  }

  if (uidt === AIButton && showUpgradeToUseAiButtonField({ triggerSource: 'field-menu-ai-button' })) {
    return
  }

  if (uidt === UITypes.Colour && showUpgradeToUseColourField({ triggerSource: 'field-menu-colour-field' })) {
    return
  }

  // EE-only: gate UUID field type behind plan feature flag
  if (uidt === UITypes.UUID && showUpgradeToUseUuidField({ triggerSource: 'field-menu-uuid-field' })) {
    return
  }

  // EE-only: gate AutoNumber field type behind plan feature flag
  if (uidt === UITypes.AutoNumber && showUpgradeToUseAutoNumberField({ triggerSource: 'field-menu-autonumber-field' })) {
    return
  }

  emits('selected', uidt)
}

const handleAutoScrollOption = () => {
  const option = document.querySelector('.nc-column-list-option-active')

  if (option) {
    setTimeout(() => {
      option?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 50)
  }
}

const onArrowDown = () => {
  activeFieldIndex.value = Math.min(activeFieldIndex.value + 1, filteredOptions.value.length - 1)
  handleAutoScrollOption()
}

const onArrowUp = () => {
  activeFieldIndex.value = Math.max(activeFieldIndex.value - 1, 0)
  handleAutoScrollOption()
}

const handleKeydownEnter = () => {
  if (filteredOptions.value[activeFieldIndex.value]) {
    onClick(filteredOptions.value[activeFieldIndex.value].name)
  } else if (filteredOptions.value[0]) {
    onClick(filteredOptions.value[activeFieldIndex.value].name)
  }
}

onMounted(() => {
  searchQuery.value = ''
  activeFieldIndex.value = options.value?.findIndex((o) => o.name === UITypes.SingleLineText) ?? -1
})

const { isSystem } = useColumnCreateStoreOrThrow()
</script>

<template>
  <div
    class="flex-1 border-1 border-nc-border-gray-medium rounded-lg flex flex-col pb-2"
    data-testid="nc-column-uitypes-options-list-wrapper"
    @keydown.arrow-down.prevent="onArrowDown"
    @keydown.arrow-up.prevent="onArrowUp"
    @keydown.enter.prevent="onClick(filteredOptions[activeFieldIndex].name)"
  >
    <div class="w-full mb-2 !border-b-1" @click.stop>
      <NcInput
        ref="inputRef"
        v-model:value="searchQuery"
        :placeholder="`${$t('general.search')} ${$t('labels.columnType').toLowerCase()}`"
        class="nc-column-type-search-input nc-toolbar-dropdown-search-field-input !border-none !shadow-none !py-2 !rounded-t-lg"
        :disabled="isSystem"
        @keydown.enter.stop="handleKeydownEnter"
        @change="activeFieldIndex = 0"
      >
        <template #prefix> <GeneralIcon icon="search" class="nc-search-icon h-4 w-4 mr-1" /> </template>
      </NcInput>
    </div>
    <div
      class="nc-column-list-wrapper flex-col w-full max-h-[290px] nc-scrollbar-thin !overflow-y-auto px-2 focus-visible:shadow-none focus-visible:outline-none focus-visible:ring-0"
    >
      <div v-if="!filteredOptions.length" class="px-2 py-6 text-nc-content-gray-muted flex flex-col items-center gap-6">
        <img
          src="~assets/img/placeholder/no-search-result-found.png"
          class="!w-[164px] flex-none"
          :alt="$t('title.noSearchResultsFound')"
        />

        {{ options?.length ? $t('title.noResultsMatchedYourSearch') : $t('title.theListIsEmpty') }}
      </div>
      <GeneralSourceRestrictionTooltip
        v-for="(option, index) in filteredOptions"
        :key="index"
        :message="$t('tooltip.typeNotAllowed')"
        :enabled="isDisabledUIType(option.name)"
      >
        <div
          class="flex w-full min-h-8 mb-px py-1 items-center justify-between px-2 rounded-md font-row"
          :class="[
            `nc-column-list-option-${index}`,
            {
              'hover:bg-nc-bg-gray-light cursor-pointer': !isDisabledUIType(option.name),
              'bg-nc-bg-gray-light nc-column-list-option-active': activeFieldIndex === index && !isDisabledUIType(option.name),
              '!text-nc-content-gray-disabled cursor-not-allowed': isDisabledUIType(option.name),
              '!text-nc-content-purple-dark': [AIButton, AIPrompt].includes(option.name),
            },
          ]"
          :data-testid="option.name"
          @click="onClick(option.name)"
        >
          <div class="flex flex-1 gap-2 items-center">
            <component
              :is="option.icon"
              class="nc-field-type-icon flex-none w-4 h-4"
              :class="isDisabledUIType(option.name) ? '!text-nc-content-gray-disabled' : 'text-nc-content-gray-muted'"
            />
            <div
              class="text-small leading-[18px]"
              :class="{
                'text-nc-content-gray': !isDisabledUIType(option.name),
                'flex-1': !searchBasisInfoMap[option.name],
              }"
            >
              {{ getUidtI18nName(option.name, t, te) }}
            </div>
            <div v-if="searchBasisInfoMap[option.name]" class="flex-1 flex">
              <NcTooltip :title="searchBasisInfoMap[option.name]" class="flex cursor-help">
                <GeneralIcon icon="info" class="flex-none h-3.5 w-3.5 text-nc-content-gray-muted" />
              </NcTooltip>
            </div>

            <span v-if="option.deprecated" class="!text-xs !text-nc-content-gray-muted">({{ $t('general.deprecated') }})</span>
            <span v-if="option.isNew" class="text-bodySm text-nc-content-purple-dark bg-nc-bg-purple-light px-2 rounded-md">{{
              $t('general.new')
            }}</span>
          </div>
          <GeneralIcon
            v-if="extraIcons && extraIcons[option.name]"
            class="!text-nc-content-gray-muted"
            :icon="extraIcons[option.name]"
          />
        </div>
      </GeneralSourceRestrictionTooltip>
    </div>
  </div>
</template>
