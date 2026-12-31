import { cloneDeep, debounce, isEqual } from 'lodash-es'
import { nextTick, reactive, ref, shallowRef, toRaw, unref, watch } from 'vue'
import type { MaybeRef } from 'vue'
import { getByPath, isRequiredByRules, rulesForTrigger, runRules, toFieldError } from '~/utils/formRules'
import type { FieldError, RuleObject, RuleResult } from '~/utils/formRules'

/** Bind it to a form item: `<NcFormItem v-bind="validateInfos.title">` */
export interface ValidateInfo {
  autoLink?: boolean
  required?: boolean
  validateStatus?: '' | 'validating' | 'success' | 'error'
  help?: any
}

export type ValidateInfos = Record<string, ValidateInfo>

interface ValidateOptions {
  trigger?: string | string[]
}

export interface UseFormOptions {
  immediate?: boolean
  validateOnRuleChange?: boolean
  debounce?: { wait?: number; leading?: boolean; trailing?: boolean; maxWait?: number }
  onValidate?: (name: string, isValid: boolean, errors: string[] | null) => void
}

const toList = <T>(value?: T | T[]) => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value])

/**
 * Validates a model against rules keyed by field path, as the model changes and on `validate()`.
 *
 * `validate()` resolves with the values and rejects with `{ values, errorFields, outOfDate }`.
 */
export function useForm(
  model: MaybeRef<Record<string, any>>,
  rules: MaybeRef<Record<string, any>> = ref({}),
  options: UseFormOptions = {},
) {
  const initialModel = cloneDeep(unref(model))

  const validateInfos = reactive<ValidateInfos>({})

  const ruleKeys = shallowRef<string[]>([])

  const rulesOf = (name: string) => toList<RuleObject>(unref(rules)[name])

  /** Only the latest validation of a field may write its result */
  const latest: Record<string, number> = {}

  let latestRun = 0

  const applyResult = (name: string, results: RuleResult[]) => {
    const info = validateInfos[name]!
    const failed = results.filter(({ errors }) => errors.length)

    info.validateStatus = failed.length ? 'error' : 'success'
    info.help = failed.length ? failed.map(({ errors }) => errors) : null
    options.onValidate?.(name, !failed.length, failed.length ? toRaw(failed[0]!.errors) : null)
  }

  const validateField = async (name: string, value: any, fieldRules: RuleObject[]) => {
    const run = (latest[name] = (latest[name] ?? 0) + 1)
    if (validateInfos[name]) validateInfos[name]!.validateStatus = 'validating'

    const results = await runRules(name, value, fieldRules)

    // Cleared or reset meanwhile: the result is no longer wanted
    if (validateInfos[name]?.validateStatus === 'validating' && latest[name] === run) applyResult(name, results)

    return toFieldError(name, results)
  }

  const validateFields = async (names: string[], { trigger }: ValidateOptions, isStrict: boolean) => {
    const run = ++latestRun
    const values: Record<string, any> = {}
    const pending: Promise<FieldError>[] = []

    for (const name of names) {
      const field = getByPath(unref(model), name)
      if (!field.isValid) {
        if (isStrict && !field.owner) throw new Error('please transfer a valid name path to validate!')
        continue
      }

      values[name] = field.value

      const fieldRules = rulesForTrigger(rulesOf(name), toList(trigger))
      if (fieldRules.length) pending.push(validateField(name, field.value, fieldRules))
    }

    const errorFields = (await Promise.all(pending)).filter(({ errors }) => errors.length)
    const outOfDate = run !== latestRun

    // eslint-disable-next-line no-throw-literal
    if (errorFields.length || outOfDate) throw { values, errorFields, outOfDate }

    return values
  }

  const validate = (names?: string | string[], validateOptions: ValidateOptions = {}) => {
    const promise = validateFields(names ? toList(names) : ruleKeys.value, validateOptions, !!names)

    // Callers that only look at `validateInfos` don't handle the rejection
    promise.catch(() => {})

    return promise
  }

  const clearValidate = (names?: string | string[]) => {
    for (const name of names ? toList(names) : ruleKeys.value) {
      if (validateInfos[name]) Object.assign(validateInfos[name]!, { validateStatus: '', help: null })
    }
  }

  const resetFields = (newValues?: Record<string, any>) => {
    Object.assign(unref(model), { ...cloneDeep(initialModel), ...newValues })

    nextTick(() => {
      for (const name of Object.keys(validateInfos)) {
        validateInfos[name] = { autoLink: false, required: isRequiredByRules(rulesOf(name)) }
      }
    })
  }

  let isFirstRuleRead = true

  /** Fields whose rules came with this update: the value set along with them is a starting value, not an edit */
  const newlyRuled = new Set<string>()

  watch(
    () => unref(rules),
    (current) => {
      const names = Object.keys(current ?? {})

      if (!isFirstRuleRead) {
        for (const name of names) if (!ruleKeys.value.includes(name)) newlyRuled.add(name)
        nextTick(() => newlyRuled.clear())
      }

      ruleKeys.value = names

      const infos = ruleKeys.value.map(
        (name) => [name, { ...validateInfos[name], autoLink: false, required: isRequiredByRules(rulesOf(name)) }] as const,
      )
      for (const name of Object.keys(validateInfos)) delete validateInfos[name]
      Object.assign(validateInfos, Object.fromEntries(infos))

      if (!isFirstRuleRead && options.validateOnRuleChange) validate()
      isFirstRuleRead = false
    },
    { deep: true, immediate: true },
  )

  let oldModel = initialModel

  let isFirstCheck = true

  const checkChanged = (current: Record<string, any>) => {
    const changed = ruleKeys.value.filter((name) => {
      if (newlyRuled.has(name)) return false

      const field = getByPath(current, name)
      return (isFirstCheck && options.immediate && field.isValid) || !isEqual(field.value, getByPath(oldModel, name).value)
    })

    isFirstCheck = false
    oldModel = cloneDeep(toRaw(current))
    validate(changed, { trigger: 'change' })
  }

  const { wait, ...debounceOptions } = options.debounce ?? {}

  watch(() => unref(model), wait ? debounce(checkChanged, wait, debounceOptions) : checkChanged, {
    immediate: !!options.immediate,
    deep: true,
  })

  return {
    modelRef: model,
    rulesRef: rules,
    initialModel,
    validateInfos,
    resetFields,
    validate,
    clearValidate,
  }
}
