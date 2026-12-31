<script lang="ts" setup>
import { computed, provide } from 'vue'
import { FormInj } from './lib/context'
import type { NcColProps, NcFormField } from './lib/context'
import { getByPath } from './lib/formRules'
import type { FieldError } from './lib/formRules'

/**
 * Collects its `NcFormItem`s and validates them on submit.
 * Items check `rules` against `model` by their `name`; items bound to `useForm` infos check nothing themselves.
 */
const props = withDefaults(
  defineProps<{
    model?: Record<string, any>
    rules?: Record<string, any>
    name?: string
    layout?: 'horizontal' | 'vertical'
    hideRequiredMark?: boolean
    labelCol?: NcColProps
    wrapperCol?: NcColProps
    validateTrigger?: string | string[]
  }>(),
  {
    layout: 'horizontal',
    validateTrigger: 'change',
  },
)

const emits = defineEmits<{
  (e: 'submit', event: Event): void
  (e: 'finish', values: Record<string, any>): void
  (e: 'finishFailed', info: { values: Record<string, any>; errorFields: FieldError[]; outOfDate: boolean }): void
}>()

const fields = new Set<NcFormField>()

const toList = <T>(value?: T | T[]) => (value === undefined ? [] : Array.isArray(value) ? value : [value])

const fieldsOf = (names?: string | string[]) => {
  const paths = names === undefined ? undefined : toList(names)
  return Array.from(fields).filter((field) => !paths || paths.includes(field.path.value.join('.')))
}

let latestRun = 0

const validateFields = async (names?: string | string[]) => {
  const run = ++latestRun
  const checked = fieldsOf(names)
  const results = await Promise.all(checked.map((field) => field.validate()))

  const values: Record<string, any> = {}
  for (const field of checked) {
    const path = field.path.value
    path.reduce((owner, key, i) => {
      if (i === path.length - 1) owner[key] = getByPath(props.model, path).value
      else owner[key] ??= {}
      return owner[key]
    }, values)
  }

  const errorFields = results.filter((result): result is FieldError => !!result?.errors.length)
  const outOfDate = run !== latestRun

  // eslint-disable-next-line no-throw-literal
  if (errorFields.length || outOfDate) throw { values, errorFields, outOfDate }

  return values
}

const validate = (names?: string | string[]) => {
  const promise = validateFields(names)

  // Callers that rely on the messages under the fields don't handle the rejection
  promise.catch(() => {})

  return promise
}

const clearValidate = (names?: string | string[]) => fieldsOf(names).forEach((field) => field.clearValidate())

const resetFields = (names?: string | string[]) => fieldsOf(names).forEach((field) => field.resetField())

const onSubmit = async (event: Event) => {
  event.preventDefault()
  event.stopPropagation()
  emits('submit', event)
  if (!props.model) return

  let values
  try {
    values = await validateFields()
  } catch (info: any) {
    return emits('finishFailed', info)
  }

  emits('finish', values)
}

provide(FormInj, {
  model: computed(() => props.model),
  rules: computed(() => props.rules),
  name: computed(() => props.name),
  isVertical: computed(() => props.layout === 'vertical'),
  labelCol: computed(() => props.labelCol),
  wrapperCol: computed(() => props.wrapperCol),
  validateTrigger: computed(() => toList(props.validateTrigger)),
  addField: (field) => fields.add(field),
  removeField: (field) => fields.delete(field),
})

defineExpose({ validate, validateFields: validate, clearValidate, resetFields })
</script>

<template>
  <form class="ant-form" :class="[`ant-form-${layout}`, { 'ant-form-hide-required-mark': hideRequiredMark }]" @submit="onSubmit">
    <slot />
  </form>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-form) {
    font-size: 13px;
    line-height: 1.54;
    color: var(--nc-content-gray);
  }
}
</style>
