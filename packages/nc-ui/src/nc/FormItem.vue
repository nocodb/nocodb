<script lang="ts" setup>
import { computed, inject, nextTick, onBeforeUnmount, provide, ref, useSlots, watch } from 'vue'
import { cloneDeep } from 'lodash-es'
import type { VNodeChild } from 'vue'
import NcCol from './Col.vue'
import NcRow from './Row.vue'
import { FormInj, FormItemInj } from './lib/context'
import type { NcColProps, NcFormField } from './lib/context'
import { getByPath, isRequiredByRules, runRules, toFieldError } from './lib/formRules'
import type { RuleObject } from './lib/formRules'

/** Label, control, message and hint of one field. */
const props = withDefaults(
  defineProps<{
    label?: string
    /** Path in the form's model. Needed for the item to check its own rules. */
    name?: string | number | (string | number)[]
    rules?: RuleObject | RuleObject[]
    required?: boolean
    /** Set by `useForm` infos: the item only shows the result */
    validateStatus?: '' | 'success' | 'warning' | 'error' | 'validating'
    help?: any
    extra?: string
    autoLink?: boolean
    labelCol?: NcColProps
    wrapperCol?: NcColProps
    validateTrigger?: string | string[]
    noStyle?: boolean
    hidden?: boolean
  }>(),
  { autoLink: true, required: undefined, validateStatus: undefined },
)

defineOptions({ inheritAttrs: false })

const slots = useSlots()

const form = inject(FormInj, null)

const path = computed(() => (props.name === undefined || props.name === '' ? [] : ([] as (string | number)[]).concat(props.name)))

const fieldId = computed(() => (path.value.length ? `${form?.name.value || 'form_item'}_${path.value.join('_')}` : undefined))

const lookup = (source?: Record<string, any>) => {
  if (!source || !path.value.length) return

  // A name can hold a dot of its own
  const whole = path.value.join('.')
  return whole in source ? { owner: source, key: whole, value: source[whole] } : getByPath(source, whole)
}

const triggers = computed(() =>
  props.validateTrigger === undefined
    ? form?.validateTrigger.value ?? ['change']
    : ([] as string[]).concat(props.validateTrigger),
)

const rules = computed<RuleObject[]>(() => {
  const own = ([] as RuleObject[]).concat(props.rules ?? lookup(form?.rules.value)?.value ?? [])
  if (props.required === undefined || isRequiredByRules(own)) return own

  return [...own, { required: props.required, trigger: triggers.value }]
})

const isRequired = computed(() => isRequiredByRules(rules.value) || !!props.required)

/* Validation */

const status = ref<NonNullable<typeof props.validateStatus>>('')

const errors = ref<any[][]>([])

const initialValue = cloneDeep(lookup(form?.model.value)?.value)

let latestRun = 0

let isResetting = false

async function validate(trigger?: string) {
  if (!path.value.length) return

  const checked = trigger
    ? rules.value.filter((rule) => {
        if (!rule.trigger && !triggers.value.length) return true
        return ([] as string[]).concat(rule.trigger ?? triggers.value).includes(trigger)
      })
    : rules.value
  if (!checked.length) return

  const run = ++latestRun
  const name = path.value.join('.')
  status.value = 'validating'
  errors.value = []

  const results = await runRules(name, lookup(form?.model.value)?.value, checked)

  if (status.value === 'validating' && run === latestRun) {
    const failed = results.filter((result) => result.errors.length)
    status.value = failed.length ? 'error' : 'success'
    errors.value = failed.map((result) => result.errors)
  }

  return toFieldError(name, results)
}

function clearValidate() {
  status.value = ''
  errors.value = []
}

function resetField() {
  clearValidate()
  const field = lookup(form?.model.value)
  if (!field?.owner) return

  // Setting the value back must not check it again
  isResetting = true
  field.owner[field.key] = cloneDeep(initialValue)
  nextTick(() => (isResetting = false))
}

const field: NcFormField = { path, fieldId, validate, clearValidate, resetField }

watch(
  () => path.value.length > 0,
  (hasName) => (hasName ? form?.addField(field) : form?.removeField(field)),
  { immediate: true },
)

onBeforeUnmount(() => form?.removeField(field))

provide(FormItemInj, {
  id: fieldId,
  onChange: () => props.autoLink && !isResetting && validate('change'),
  onBlur: () => props.autoLink && validate('blur'),
})

/* Display */

const shownStatus = computed(() => props.validateStatus ?? (errors.value.length ? 'error' : status.value))

const messages = computed<any[]>(() => {
  if (props.help !== undefined && props.help !== null) return Array.isArray(props.help) ? props.help : [props.help]
  return errors.value
})

const Message = ({ content }: { content: any }) => (Array.isArray(content) ? content.flat(2) : content) as VNodeChild
Message.props = ['content']

const labelCol = computed(() => props.labelCol ?? form?.labelCol.value)

const wrapperCol = computed(() => props.wrapperCol ?? form?.wrapperCol.value)

/** The hint gives way to a message. */
const showsHint = computed(() => !!slots.help && (props.help === undefined || props.help === null))

const hasHelp = computed(() => !!slots.help || messages.value.length > 0 || (props.help !== undefined && props.help !== null))

defineExpose({ validate, clearValidate, resetField })
</script>

<template>
  <slot v-if="noStyle" />
  <NcRow
    v-else
    v-bind="$attrs"
    class="ant-form-item"
    :class="{
      'ant-form-item-with-help': hasHelp,
      'ant-form-item-has-success': shownStatus === 'success',
      'ant-form-item-has-warning': shownStatus === 'warning',
      'ant-form-item-has-error': shownStatus === 'error',
      'ant-form-item-is-validating': shownStatus === 'validating',
      'ant-form-item-hidden': hidden,
    }"
  >
    <NcCol v-if="label || $slots.label" v-bind="labelCol" class="ant-form-item-label">
      <label :for="fieldId" :class="{ 'ant-form-item-required': isRequired }" :title="label">
        <slot name="label">{{ label }}</slot>
      </label>
    </NcCol>
    <NcCol v-bind="wrapperCol" class="ant-form-item-control">
      <div class="ant-form-item-control-input">
        <div class="ant-form-item-control-input-content">
          <slot />
        </div>
      </div>
      <div v-if="showsHint || messages.length" class="ant-form-item-explain ant-form-item-explain-connected">
        <div v-if="showsHint" role="alert" :class="shownStatus ? `ant-form-item-explain-${shownStatus}` : ''">
          <slot name="help" />
        </div>
        <template v-else>
          <div
            v-for="(content, i) of messages"
            :key="i"
            role="alert"
            :class="shownStatus ? `ant-form-item-explain-${shownStatus}` : ''"
          >
            <Message :content="content" />
          </div>
        </template>
      </div>
      <div v-if="extra || $slots.extra" class="ant-form-item-extra">
        <slot name="extra">{{ extra }}</slot>
      </div>
    </NcCol>
  </NcRow>
</template>

<style lang="scss">
/* One class of weight, so these beat the row's, column's and inputs' own defaults in any load order */
@layer nc-components {
  .ant-form-item {
    margin-bottom: 24px;
    font-size: 13px;
    line-height: 1.54;
  }

  .ant-form-item:where(.ant-form-item-with-help) {
    margin-bottom: 0;
  }

  .ant-form-item:where(.ant-form-item-hidden) {
    display: none;
  }

  .ant-form-vertical :where(.ant-form-item) {
    flex-direction: column;
  }

  :where(.ant-form-item-label) {
    overflow: hidden;
    text-align: end;
    white-space: nowrap;
  }

  .ant-form-vertical :where(.ant-form-item-label) {
    padding-bottom: 8px;
    text-align: start;
    white-space: initial;
  }

  :where(.ant-form-item-label > label) {
    position: relative;
    display: inline-flex;
    align-items: center;
    max-width: 100%;
    height: 32px;
  }

  .ant-form-vertical :where(.ant-form-item-label > label) {
    height: auto;
  }

  :where(.ant-form-horizontal .ant-form-item-label > label)::after {
    margin: 0 8px 0 2px;
    content: ':';
  }

  :where(.ant-form:not(.ant-form-hide-required-mark) .ant-form-item-label > .ant-form-item-required)::before {
    margin-inline-end: 4px;
    line-height: 1;
    color: var(--nc-content-red-dark);
    content: '*';
  }

  .ant-form-item-control {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-width: 0;
  }

  .ant-form-vertical :where(.ant-form-item-control) {
    flex: auto;
  }

  /* Without a label the field fills the row, also when the row centres its items */
  :where(.ant-form-item-control:first-child:not([class*='ant-col-'])) {
    width: 100%;
  }

  :where(.ant-form-item-control-input) {
    position: relative;
    display: flex;
    align-items: center;
    min-height: 32px;
  }

  :where(.ant-form-item-control-input-content) {
    flex: auto;
    max-width: 100%;
  }

  .ant-form-item-control-input-content :where(.ant-select) {
    width: 100%;
  }

  :where(.ant-form-item-explain),
  :where(.ant-form-item-extra) {
    min-height: 24px;
    color: var(--nc-content-gray-muted);
  }

  :where(.ant-form-item-explain-error) {
    color: var(--nc-content-red-dark);
  }

  :where(.ant-form-item-explain-warning) {
    color: var(--nc-content-orange-dark);
  }

  /* Frame of a control with an error */
  .ant-form-item-has-error :where(.ant-input:not(.ant-input-borderless, .ant-input-disabled)),
  .ant-form-item-has-error :where(.ant-input-affix-wrapper:not(.ant-input-affix-wrapper-borderless)),
  .ant-form-item-has-error :where(.ant-input-number:not(.ant-input-number-borderless)),
  .ant-form-item-has-error :where(.ant-picker:not(.ant-picker-disabled)),
  .ant-form-item-has-error :where(.ant-select:not(.ant-select-disabled) .ant-select-selector) {
    border-color: var(--nc-border-coloured-red);
  }

  /* Cells and borderless inputs draw no box of their own */
  .ant-form-item-has-error
    :where(
      .ant-input:focus:not(.ant-input-borderless, .ant-input-affix-wrapper > .ant-input),
      .ant-input-affix-wrapper-focused:not(.ant-input-affix-wrapper-borderless),
      .ant-input-number-focused:not(.ant-input-number-borderless),
      .ant-picker-focused,
      .ant-select-focused .ant-select-selector
    ):where(:not(.nc-cell *)) {
    @apply shadow-error;
  }
}
</style>
