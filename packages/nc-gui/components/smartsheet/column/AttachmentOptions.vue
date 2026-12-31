<script setup lang="ts">
import { fileMimeTypes } from './utils'

const props = defineProps<{
  value: any
}>()

const emit = defineEmits(['update:value'])

const vModel = useVModel(props, 'value', emit)

const validators = {}

const { setAdditionalValidations, validateInfos } = useColumnCreateStoreOrThrow()

const { appInfo } = useGlobal()

const searchValue = ref<string>('')

setAdditionalValidations({
  ...validators,
})

// set default value
vModel.value.meta = {
  ...(appInfo.value.ee && {
    // Maximum Number of Attachments per cell
    maxNumberOfAttachments: Math.max(1, +appInfo.value.ncMaxAttachmentsAllowed || 50) || 50,
    // Maximum File Size per file
    maxAttachmentSize: Math.max(1, +appInfo.value.ncAttachmentFieldSize || 20) || 20,
    // allow all mime types by default
    supportedAttachmentMimeTypes: ['*'],
  }),
  ...(vModel.value.meta || {}),
}

const expandedKeys = ref<string[]>([])

const allowAllMimeTypeCheckbox = ref(true)

const checkedKeys = computed(() => {
  const keys = new Set<string>(vModel.value.meta.supportedAttachmentMimeTypes ?? [])

  // A group stands for all of its types, and the other way round
  for (const group of fileMimeTypes) {
    if (keys.has(group.key)) group.children.forEach(({ key }) => keys.add(key))
    else if (group.children.every(({ key }) => keys.has(key))) keys.add(group.key)
  }

  return keys
})

const isPartlyChecked = (group: (typeof fileMimeTypes)[number]) =>
  !checkedKeys.value.has(group.key) && group.children.some(({ key }) => checkedKeys.value.has(key))

function toggleKeys(group: (typeof fileMimeTypes)[number], keys: string[], checked: boolean) {
  const next = new Set(checkedKeys.value)
  if (!checked) next.delete(group.key)
  keys.forEach((key) => (checked ? next.add(key) : next.delete(key)))

  if (group.children.every(({ key }) => next.has(key))) next.add(group.key)
  vModel.value.meta.supportedAttachmentMimeTypes = [...next]
}

function toggleGroup(key: string) {
  expandedKeys.value = expandedKeys.value.includes(key)
    ? expandedKeys.value.filter((item) => item !== key)
    : [...expandedKeys.value, key]
}

function titleParts(title: string) {
  const at = searchValue.value ? title.indexOf(searchValue.value) : -1
  if (at < 0) return [title, '', '']

  const end = at + searchValue.value.length
  return [title.slice(0, at), title.slice(at, end), title.slice(end)]
}

function allowAllMimeTypeCheckboxOnChange(evt: { target: { checked: boolean } }) {
  if (evt.target.checked) {
    vModel.value.meta.supportedAttachmentMimeTypes = ['*']
  } else {
    vModel.value.meta.supportedAttachmentMimeTypes = ['application', 'audio', 'image', 'video', 'misc']
  }
}

watch(searchValue, (value) => {
  expandedKeys.value = fileMimeTypes
    .filter(({ children }) => children.some(({ title }) => title.includes(value)))
    .map(({ key }) => key)
})
</script>

<template>
  <NcRow class="my-2" :gutter="8">
    <NcCol :span="12">
      <NcFormItem v-bind="validateInfos['meta.maxNumberOfAttachments']" :label="$t('labels.maxNumberOfAttachments')">
        <NcInputNumber
          v-model:value="vModel.meta.maxNumberOfAttachments"
          :min="1"
          class="!w-full nc-attachment-max-count nc-input-shadow"
        />
      </NcFormItem>
    </NcCol>

    <NcCol :span="12">
      <NcFormItem v-bind="validateInfos['meta.maxAttachmentSize']" :label="$t('labels.maxAttachmentSizeMb')">
        <NcInputNumber
          v-model:value="vModel.meta.maxAttachmentSize"
          :min="1"
          class="!w-full nc-attachment-max-size nc-input-shadow"
        />
      </NcFormItem>
    </NcCol>

    <NcCol class="mt-4" :span="24">
      <NcFormItem
        v-bind="validateInfos['meta.supportedAttachmentMimeTypes']"
        class="!p-[10px] rounded-lg border-1 border-nc-border-gray-medium"
      >
        <NcCheckbox
          v-model:checked="allowAllMimeTypeCheckbox"
          class="nc-allow-all-mime-type-checkbox"
          name="virtual"
          @change="allowAllMimeTypeCheckboxOnChange"
        >
          {{ $t('title.allowAllMimeTypes') }}
        </NcCheckbox>
        <div v-if="!allowAllMimeTypeCheckbox" class="mt-[5px]">
          <NcInput v-model:value="searchValue" class="mt-[5px] mb-[15px] nc-input-shadow" :placeholder="$t('general.search')">
            <template #suffix><GeneralIcon icon="search" class="text-nc-content-gray-muted" /></template>
          </NcInput>
          <div class="max-h-[250px] overflow-y-auto nc-scrollbar-thin bg-nc-bg-gray-extralight my-[10px] rounded-md py-1">
            <div v-for="group of fileMimeTypes" :key="group.key">
              <div class="flex items-center gap-1 h-7 px-1">
                <NcButton
                  type="text"
                  size="xxsmall"
                  :aria-expanded="expandedKeys.includes(group.key)"
                  :aria-label="group.title"
                  @click="toggleGroup(group.key)"
                >
                  <GeneralIcon
                    icon="ncChevronRight"
                    class="transition-transform"
                    :class="{ 'transform rotate-90': expandedKeys.includes(group.key) }"
                  />
                </NcButton>
                <NcCheckbox
                  :checked="checkedKeys.has(group.key)"
                  :indeterminate="isPartlyChecked(group)"
                  @update:checked="(checked: boolean) => toggleKeys(group, [group.key, ...group.children.map(({ key }) => key)], checked)"
                >
                  {{ group.title }}
                </NcCheckbox>
              </div>
              <template v-if="expandedKeys.includes(group.key)">
                <div v-for="type of group.children" :key="type.key" class="flex items-center h-7 pl-12">
                  <NcCheckbox
                    :checked="checkedKeys.has(type.key)"
                    @update:checked="(checked: boolean) => toggleKeys(group, [type.key], checked)"
                  >
                    <span>{{ titleParts(type.title)[0] }}</span>
                    <span class="text-primary font-bold">{{ titleParts(type.title)[1] }}</span>
                    <span>{{ titleParts(type.title)[2] }}</span>
                  </NcCheckbox>
                </div>
              </template>
            </div>
          </div>
        </div>
      </NcFormItem>
    </NcCol>
  </NcRow>
</template>
