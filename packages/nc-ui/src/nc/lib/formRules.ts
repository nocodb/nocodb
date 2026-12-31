import AsyncValidator from 'async-validator'
import type { RuleItem } from 'async-validator'

type Trigger = 'change' | 'blur'

export interface RuleObject extends Omit<RuleItem, 'validator'> {
  trigger?: Trigger | Trigger[] | string | string[]
  /** Reports the message without failing the validation */
  warningOnly?: boolean
  validator?: (rule: any, value: any, callback: (error?: any) => void) => Promise<any> | any
}

export interface RuleResult {
  rule: RuleObject
  errors: any[]
}

export interface FieldError {
  name: string
  errors: any[]
  warnings: any[]
}

const invalidType = (field: string, type: string) => `'${field}' is not a valid ${type}`

const MESSAGES = {
  default: (field: string) => `Validation error on field '${field}'`,
  required: (field: string) => `'${field}' is required`,
  enum: (field: string, values: string) => `'${field}' must be one of [${values}]`,
  whitespace: (field: string) => `'${field}' cannot be empty`,
  types: Object.fromEntries(
    ['string', 'method', 'array', 'object', 'number', 'date', 'boolean', 'integer', 'float', 'regexp', 'email', 'url', 'hex'].map(
      (type) => [type, (field: string) => invalidType(field, type)],
    ),
  ),
  string: {
    len: (field: string, len: number) => `'${field}' must be exactly ${len} characters`,
    min: (field: string, min: number) => `'${field}' must be at least ${min} characters`,
    max: (field: string, max: number) => `'${field}' cannot be longer than ${max} characters`,
    range: (field: string, min: number, max: number) => `'${field}' must be between ${min} and ${max} characters`,
  },
  number: {
    len: (field: string, len: number) => `'${field}' must equal ${len}`,
    min: (field: string, min: number) => `'${field}' cannot be less than ${min}`,
    max: (field: string, max: number) => `'${field}' cannot be greater than ${max}`,
    range: (field: string, min: number, max: number) => `'${field}' must be between ${min} and ${max}`,
  },
  array: {
    len: (field: string, len: number) => `'${field}' must be exactly ${len} in length`,
    min: (field: string, min: number) => `'${field}' cannot be less than ${min} in length`,
    max: (field: string, max: number) => `'${field}' cannot be greater than ${max} in length`,
    range: (field: string, min: number, max: number) => `'${field}' must be between ${min} and ${max} in length`,
  },
  pattern: {
    mismatch: (field: string, _value: unknown, pattern: RegExp) => `'${field}' does not match pattern ${pattern}`,
  },
}

/** A validator can return a promise or call back. A rejection without a reason still counts as an error. */
const wrapValidator =
  (validator: NonNullable<RuleObject['validator']>) => (rule: any, value: any, callback: (error?: any) => void) => {
    let hasPromise = false

    const result = validator(rule, value, (error) => {
      Promise.resolve().then(() => !hasPromise && callback(error))
    })

    hasPromise = typeof result?.then === 'function'
    if (hasPromise) {
      result.then(
        () => callback(),
        (error: any) => callback(error || ' '),
      )
    }
  }

const validateRule = async (name: string, value: any, rule: RuleObject): Promise<any[]> => {
  const { trigger: _trigger, warningOnly: _warningOnly, validator, ...rest } = rule
  const item: any = { ...rest }
  if (validator) item.validator = wrapValidator(validator)

  const schema = new AsyncValidator({ [name]: [item] })
  schema.messages(MESSAGES as any)

  try {
    await schema.validate({ [name]: value }, { suppressWarning: true } as any)
    return []
  } catch (e: any) {
    if (!e.errors) {
      console.error(e)
      return [MESSAGES.default(name)]
    }

    return e.errors.map(({ message }: any) => message)
  }
}

/** Runs every rule on one value. Never rejects. */
export const runRules = (name: string, value: any, rules: RuleObject[]): Promise<RuleResult[]> =>
  Promise.all(rules.map(async (rule) => ({ rule, errors: await validateRule(name, value, rule) })))

export const toFieldError = (name: string, results: RuleResult[]): FieldError => ({
  name,
  errors: results.filter(({ rule }) => !rule.warningOnly).flatMap(({ errors }) => errors),
  warnings: results.filter(({ rule }) => rule.warningOnly).flatMap(({ errors }) => errors),
})

export const isRequiredByRules = (rules?: RuleObject[]) => !!rules?.some((rule) => rule.required)

/** Rules for this event. Rules without a trigger run on change. */
export const rulesForTrigger = (rules: RuleObject[] = [], triggers: string[] = [], defaults: string[] = ['change']) =>
  triggers.length
    ? rules.filter((rule) => {
        const own = rule.trigger ? ([] as string[]).concat(rule.trigger) : defaults
        return own.some((trigger) => triggers.includes(trigger))
      })
    : rules

/** Follows a path such as `dataSource.connection.port` or `tables[0].title`. */
export const getByPath = (model: any, path: string | (string | number)[]) => {
  const keys = Array.isArray(path)
    ? path.map(String)
    : path
        .replace(/\[(\w+)\]/g, '.$1')
        .replace(/^\./, '')
        .split('.')

  let owner = model
  for (const key of keys.slice(0, -1)) {
    if (owner === null || typeof owner !== 'object' || !(key in owner)) return { isValid: false, key, value: undefined }
    owner = owner[key]
  }

  const key = keys[keys.length - 1]!
  const isValid = owner !== null && typeof owner === 'object' && key in owner
  return { isValid, owner, key, value: owner?.[key] }
}
