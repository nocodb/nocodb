<script lang="ts" setup>
/** Picks files with the file dialog or, with `dragger`, by dropping them on it. */
const props = withDefaults(
  defineProps<{
    fileList?: UploadFile[]
    accept?: string
    name?: string
    multiple?: boolean
    maxCount?: number
    disabled?: boolean
    dragger?: boolean
    showUploadList?: boolean
    /** `false` keeps the file without uploading it, `UPLOAD_IGNORE` leaves it out */
    beforeUpload?: (file: any, files: any[]) => any
    /** Uploads one file. Without it, files are done once they are picked. */
    customRequest?: (options: { file: any; onSuccess: (response?: any) => void; onError: (error?: any) => void }) => void
  }>(),
  { name: 'file', showUploadList: true, multiple: false },
)

const emits = defineEmits<{
  (e: 'update:fileList', files: any[]): void
  (e: 'change', info: UploadChangeParam): void
  (e: 'reject', files: any[]): void
}>()

defineOptions({ inheritAttrs: false })

const inputRef = ref<HTMLInputElement>()

const isDragOver = ref(false)

const files = ref<UploadFile[]>(props.fileList ?? [])

watch(
  () => props.fileList,
  (list) => (files.value = list ?? []),
)

let count = 0

const commit = (file: UploadFile, list: UploadFile[]) => {
  files.value = list
  emits('update:fileList', list)
  emits('change', { file, fileList: list })
}

const limit = (list: UploadFile[]) => {
  if (!props.maxCount) return list
  return props.maxCount === 1 ? list.slice(-1) : list.slice(0, props.maxCount)
}

const finish = (uid: string, patch: Partial<UploadFile>) => {
  const file = files.value.find((item) => item.uid === uid)
  if (!file) return

  const finished = { ...file, ...patch }
  commit(
    finished,
    files.value.map((item) => (item.uid === uid ? finished : item)),
  )
}

const addFiles = async (picked: File[]) => {
  const batch = (props.multiple ? picked : picked.slice(0, 1)).map((file) =>
    Object.assign(file, { uid: `nc-upload-${Date.now()}-${++count}` }),
  )

  const checked = await Promise.all(
    batch.map(async (file) => {
      try {
        return { file, result: await props.beforeUpload?.(file, batch) }
      } catch {
        return { file, result: false }
      }
    }),
  )

  const uploads: (File & { uid: string })[] = []

  for (const { file, result } of checked) {
    if (result === UPLOAD_IGNORE) continue

    const isUploading = result !== false
    const item: UploadFile = {
      uid: file.uid,
      name: file.name,
      size: file.size,
      type: file.type,
      lastModified: file.lastModified,
      originFileObj: file,
      percent: 0,
      status: isUploading ? (props.customRequest ? 'uploading' : 'done') : undefined,
    }

    const list = limit([...files.value, item])
    if (!list.includes(item)) continue

    commit(item, list)
    if (isUploading) uploads.push(file)
  }

  if (!props.customRequest) return

  // The owner has the new list by now
  await nextTick()
  for (const file of uploads) {
    props.customRequest({
      file,
      onSuccess: (response) => finish(file.uid, { status: 'done', percent: 100, response }),
      onError: (error) => finish(file.uid, { status: 'error', error }),
    })
  }
}

const remove = (file: UploadFile) =>
  commit(
    { ...file, status: 'removed' },
    files.value.filter((item) => item.uid !== file.uid),
  )

const open = () => !props.disabled && inputRef.value?.click()

const onPick = (event: Event) => {
  const input = event.target as HTMLInputElement
  addFiles(Array.from(input.files ?? []))

  // Lets the same file be picked again
  input.value = ''
}

const onDrop = (event: DragEvent) => {
  isDragOver.value = false
  if (props.disabled || !props.dragger) return

  const dropped = Array.from(event.dataTransfer?.files ?? [])
  const rejected = dropped.filter((file) => !isFileAccepted(file, props.accept))
  addFiles(dropped.filter((file) => !rejected.includes(file)))
  if (rejected.length) emits('reject', rejected)
}

defineExpose({ open })
</script>

<template>
  <span class="nc-upload">
    <div
      v-bind="$attrs"
      class="ant-upload"
      :class="{
        'ant-upload-drag': dragger,
        'ant-upload-select': !dragger,
        'ant-upload-drag-hover': isDragOver,
        'ant-upload-disabled': disabled,
      }"
      @drop.prevent="onDrop"
      @dragover.prevent="isDragOver = dragger && !disabled"
      @dragleave.prevent="isDragOver = false"
    >
      <span
        class="ant-upload"
        :class="{ 'ant-upload-btn': dragger }"
        role="button"
        :tabindex="disabled ? undefined : 0"
        @click="open"
        @keydown.enter.self="open"
      >
        <input
          ref="inputRef"
          type="file"
          class="!hidden"
          :name="name"
          :accept="accept"
          :multiple="multiple"
          :disabled="disabled"
          @click.stop
          @change="onPick"
        />
        <div v-if="dragger" class="ant-upload-drag-container"><slot /></div>
        <slot v-else />
      </span>
    </div>
    <div v-if="showUploadList" class="ant-upload-list">
      <div v-for="file of files" :key="file.uid" class="ant-upload-list-picture-container">
        <slot name="itemRender" v-bind="{ file, actions: { remove: () => remove(file) } }">
          <div class="flex items-center gap-2 py-1 text-bodyDefaultSm text-nc-content-gray-subtle">
            <NcTooltip show-on-truncate-only class="flex-1 truncate">
              <template #title>{{ file.name }}</template>
              {{ file.name }}
            </NcTooltip>
            <NcButton v-if="!disabled" type="text" size="xxsmall" :aria-label="$t('general.remove')" @click="remove(file)">
              <GeneralIcon icon="close" />
            </NcButton>
          </div>
        </slot>
      </div>
    </div>
  </span>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-upload-select) {
    display: inline-block;
  }

  :where(.ant-upload:not(.ant-upload-disabled) > .ant-upload) {
    cursor: pointer;
  }

  :where(.ant-upload-disabled) {
    cursor: not-allowed;
  }

  :where(.ant-upload-drag) {
    width: 100%;
    height: 100%;
    text-align: center;
    background-color: var(--nc-bg-gray-extralight);
    border: 1px dashed var(--nc-border-gray-dark);
    border-radius: 8px;
    transition: border-color 0.15s;
  }

  :where(.ant-upload-drag:not(.ant-upload-disabled):hover, .ant-upload-drag-hover) {
    border-color: var(--nc-border-brand);
  }

  :where(.ant-upload-btn) {
    display: table;
    width: 100%;
    height: 100%;
    padding: 16px 0;
    outline: none;
  }

  :where(.ant-upload-btn:focus-visible) {
    border-radius: inherit;
    box-shadow: 0 0 0 2px rgba(var(--rgb-color-brand-500), 0.24);
  }

  :where(.ant-upload-drag-container) {
    display: table-cell;
    vertical-align: middle;
  }

  :where(.ant-upload-drag-icon) {
    margin-bottom: 20px;
  }

  :where(.ant-upload-text) {
    margin-bottom: 4px;
    font-size: 16px;
    color: var(--nc-content-gray);
  }

  :where(.ant-upload-hint) {
    font-size: 13px;
    color: var(--nc-content-gray-muted);
  }
}
</style>
