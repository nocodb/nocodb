import type { ComputedRef, InjectionKey, Ref } from 'vue'
import type { FieldError } from './formRules'
import type { NcTooltipGroup } from './types'

export const TooltipProviderInj: InjectionKey<NcTooltipGroup> = Symbol('tooltip-provider')

export interface NcMenuContext {
  /** Class prefix: menus in a dropdown and menus on a page look different */
  prefix: string
  mode: Ref<'vertical' | 'inline'>
  inlineIndent: Ref<number>
  parentKeys: string[]
  selectedKeys: Ref<string[]>
  /** The submenu open at this level; only one is open at a time. */
  openSubMenu: Ref<symbol | null>
  /** Turns off every item, whatever its own `disabled` says */
  disabled: Ref<boolean>
  onItemClick: (info: { key?: string; keyPath: string[]; domEvent: Event }) => void
}

export const MenuInj: InjectionKey<NcMenuContext | null> = Symbol('menu-injection')

/** Set by a dropdown for the menus it holds. */
export const IsDropdownMenuInj: InjectionKey<boolean> = Symbol('is-dropdown-menu-injection')

export interface NcCollapseContext {
  openKeys: Ref<string[]>
  toggle: (key: string | number) => void
  expandIcon?: (props: { isActive: boolean; panelKey: string | number }) => any
}

export const CollapseInj: InjectionKey<NcCollapseContext | null> = Symbol('collapse-injection')

export interface NcRadioGroupContext {
  value: Ref<any>
  disabled: Ref<boolean>
  name: string
  select: (value: any, event: Event) => void
}

export const RadioGroupInj: InjectionKey<NcRadioGroupContext | null> = Symbol('radio-group-injection')

export interface NcCheckboxGroupContext {
  value: Ref<any[]>
  disabled: Ref<boolean>
  toggle: (value: any, checked: boolean) => void
}

export const CheckboxGroupInj: InjectionKey<NcCheckboxGroupContext | null> = Symbol('checkbox-group-injection')

export interface NcPopupContext {
  popupRef: Ref<HTMLElement | null>
  isShown: Ref<boolean>
  onMousedown: () => void
  onMouseenter: () => void
  onMouseleave: (e: MouseEvent) => void
}

/** Tells a popup that the pointer is in one opened from inside it, which must not close it. */
export const PopupContextInj: InjectionKey<NcPopupContext | null> = Symbol('popup-injection')

/** Layer of a raised dialog; popups and dialogs opened inside it open on the same layer or above */
export const DialogZIndexInj: InjectionKey<Ref<number | undefined> | null> = Symbol('dialog-z-index-injection')

/** Element that popups below it render into, instead of the body */
export const PopupContainerInj: InjectionKey<Ref<HTMLElement | undefined> | null> = Symbol('popup-container-injection')

export interface NcFormItemContext {
  /** Links the label to the control */
  id: Ref<string | undefined>
  onChange: () => void
  onBlur: () => void
}

export const FormItemInj: InjectionKey<NcFormItemContext | null> = Symbol('nc-form-item-injection')

export interface NcFormField {
  path: ComputedRef<(string | number)[]>
  fieldId: ComputedRef<string | undefined>
  validate: (trigger?: string) => Promise<FieldError | undefined>
  clearValidate: () => void
  resetField: () => void
}

export interface NcFormContext {
  model: ComputedRef<Record<string, any> | undefined>
  rules: ComputedRef<Record<string, any> | undefined>
  name: ComputedRef<string | undefined>
  isVertical: ComputedRef<boolean>
  labelCol: ComputedRef<NcColProps | undefined>
  wrapperCol: ComputedRef<NcColProps | undefined>
  /** When fields are checked on their own; an empty list waits for the submit */
  validateTrigger: ComputedRef<string[]>
  addField: (field: NcFormField) => void
  removeField: (field: NcFormField) => void
}

export interface NcColProps {
  span?: number
  pull?: number
  class?: string
}

export const FormInj: InjectionKey<NcFormContext | null> = Symbol('nc-form-injection')

/** Space between the columns of a row, in pixels */
export const RowGutterInj: InjectionKey<ComputedRef<[number, number]>> = Symbol('nc-row-gutter-injection')
