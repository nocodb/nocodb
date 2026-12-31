<script setup lang="ts">
import Draggable from 'vuedraggable'
import {
  PlanFeatureTypes,
  type ProgressColorCondition,
  type ProgressColorOperator,
  type ProgressColorRule,
  generateRandomUuid,
  progressColorOperatorLabels,
  progressColorOperators,
} from 'nocodb-sdk'

const props = defineProps<{
  meta: Record<string, any>
  disabled?: boolean
}>()

const emit = defineEmits<{
  'update:meta': [meta: Record<string, any>]
}>()

const { t } = useI18n()

const { blockPercentProgressColor, getMinPlanTitleForFeature } = useEeConfig()

const isOpen = ref(false)

/** Swatch panel open for a rule id, or `default` for the fallback colour. */
const openColorPanelId = ref<string | null>(null)

const isLocked = computed(() => blockPercentProgressColor.value || !!props.disabled)

const RULE_COLORS = (['green', 'orange', 'red', 'purple', 'blue', 'yellow', 'pink', 'teal', 'maroon'] as const).map(
  (c) => themeV3Colors[c]['500'],
)

const rules = computed<ProgressColorRule[]>(() => props.meta.progress_color_conditions ?? [])

function setRules(next: ProgressColorRule[]) {
  emit('update:meta', { ...props.meta, progress_color_conditions: next.length ? next : undefined })
}

function setDefaultColor(color?: string) {
  emit('update:meta', { ...props.meta, progress_color: color || undefined })
}

const newCondition = (): ProgressColorCondition => ({ id: generateRandomUuid(), comparison_op: 'gt', value: null })

const patchRule = (id: string, patch: Partial<ProgressColorRule>) => {
  setRules(rules.value.map((r) => (r.id === id ? { ...r, ...patch } : r)))
}

// First palette colour no rule uses yet, so a new rule stands apart.
const nextRuleColor = () => {
  const used = new Set(rules.value.map((r) => r.color?.toLowerCase()))
  return RULE_COLORS.find((c) => !used.has(c.toLowerCase())) ?? RULE_COLORS[0]
}

const addRule = () => {
  setRules([
    ...rules.value,
    { id: generateRandomUuid(), color: nextRuleColor(), logical_op: 'and', conditions: [newCondition()] },
  ])
}

const duplicateRule = (rule: ProgressColorRule) => {
  const index = rules.value.findIndex((r) => r.id === rule.id)
  const copy = {
    ...rule,
    id: generateRandomUuid(),
    conditions: rule.conditions.map((c) => ({ ...c, id: generateRandomUuid() })),
  }
  const next = [...rules.value]
  next.splice(index + 1, 0, copy)
  setRules(next)
}

const removeRule = (id: string) => setRules(rules.value.filter((r) => r.id !== id))

const addCondition = (rule: ProgressColorRule) => patchRule(rule.id, { conditions: [...rule.conditions, newCondition()] })

const patchCondition = (rule: ProgressColorRule, conditionId: string, patch: Partial<ProgressColorCondition>) => {
  patchRule(rule.id, { conditions: rule.conditions.map((c) => (c.id === conditionId ? { ...c, ...patch } : c)) })
}

const removeCondition = (rule: ProgressColorRule, conditionId: string) => {
  const conditions = rule.conditions.filter((c) => c.id !== conditionId)
  if (!conditions.length) return removeRule(rule.id)
  patchRule(rule.id, { conditions })
}

const isIncomplete = (c: ProgressColorCondition) => c.value === null || c.value === undefined || Number.isNaN(Number(c.value))

const hasIncomplete = computed(() => rules.value.some((r) => r.conditions.some(isIncomplete)))

const formatValue = (value: number | null) => (value === null || value === undefined ? '…' : `${value}%`)

const ruleSummary = (rule: ProgressColorRule) =>
  rule.conditions
    .map(
      (c, i) =>
        `${i === 0 ? t('labels.where') : t(rule.logical_op === 'or' ? 'general.or' : 'general.and').toLowerCase()} ${
          progressColorOperatorLabels[c.comparison_op]
        } ${formatValue(c.value)}`,
    )
    .join(' ')

const operatorOptions = progressColorOperators.map((op) => ({ value: op, label: progressColorOperatorLabels[op] }))

const triggerSwatches = computed(() =>
  [...rules.value.map((r) => r.color), props.meta.progress_color].filter(Boolean).slice(0, 4),
)

const triggerLabel = computed(() => {
  // Matches the cells, which ignore stored colours on a plan without the feature.
  if (blockPercentProgressColor.value) return t('general.none')
  if (rules.value.length) return t('labels.colorConditionsCount', { n: rules.value.length }, rules.value.length)
  return props.meta.progress_color ? t('labels.custom') : t('general.default')
})

const lockedTooltip = computed(() =>
  blockPercentProgressColor.value
    ? t('upgrade.progressBarColorUpgrade', {
        plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_PERCENT_PROGRESS_COLOR),
      })
    : '',
)

// Text of the threshold being edited, rendered as typed so a re-render can't rewrite "10." to "10".
const valueDraft = ref<{ id: string; raw: string } | null>(null)

const displayValue = (c: ProgressColorCondition) => (valueDraft.value?.id === c.id ? valueDraft.value.raw : c.value ?? '')

const onValueInput = (rule: ProgressColorRule, conditionId: string, raw: string) => {
  valueDraft.value = { id: conditionId, raw }
  const parsed = raw.trim() === '' ? null : Number(raw)
  const value = parsed === null || Number.isNaN(parsed) ? null : parsed
  if (rule.conditions.find((c) => c.id === conditionId)?.value === value) return
  patchCondition(rule, conditionId, { value })
}

const onOperatorChange = (rule: ProgressColorRule, conditionId: string, op: ProgressColorOperator) =>
  patchCondition(rule, conditionId, { comparison_op: op })
</script>

<template>
  <div class="flex items-center gap-2">
    <NcTooltip :disabled="!blockPercentProgressColor" placement="bottom" class="flex-1 min-w-0">
      <template #title>{{ lockedTooltip }}</template>

      <NcDropdown
        v-model:visible="isOpen"
        :disabled="isLocked"
        placement="bottomLeft"
        overlay-class-name="nc-percent-color-dropdown"
      >
        <button
          type="button"
          class="nc-percent-color-trigger"
          :class="{ 'is-disabled': isLocked }"
          :aria-disabled="isLocked"
          data-testid="nc-percent-progress-color"
        >
          <span v-if="triggerSwatches.length && !blockPercentProgressColor" class="flex flex-none -space-x-1">
            <span
              v-for="(color, i) of triggerSwatches"
              :key="i"
              class="w-4 h-4 rounded-full ring-2 ring-nc-bg-default"
              :style="{ backgroundColor: color }"
            />
          </span>
          <span class="flex-1 truncate text-left" :class="isLocked ? 'text-nc-content-gray-muted' : 'text-nc-content-gray'">
            {{ triggerLabel }}
          </span>
          <GeneralIcon icon="arrowDown" class="nc-select-arrow" />
        </button>

        <template #overlay>
          <div class="w-[440px] flex flex-col" data-testid="nc-percent-color-panel" @click.stop>
            <div class="px-4 pt-3 pb-1 text-bodyDefaultSm text-nc-content-gray-subtle">
              {{ $t('msg.info.progressColorFirstMatch') }}
            </div>

            <div class="px-4 py-2 flex flex-col gap-2 max-h-80 overflow-y-auto nc-scrollbar-thin">
              <Draggable
                :model-value="rules"
                item-key="id"
                handle=".nc-percent-color-drag"
                ghost-class="opacity-50"
                class="flex flex-col gap-2"
                @update:model-value="setRules"
              >
                <template #item="{ element: rule }">
                  <div
                    class="rounded-lg border-1 border-nc-border-gray-medium p-2 flex flex-col gap-2"
                    :data-testid="`nc-percent-color-rule-${rule.id}`"
                  >
                    <div class="flex items-center gap-2">
                      <NcDropdown
                        :visible="openColorPanelId === rule.id"
                        placement="bottomLeft"
                        @update:visible="(v: boolean) => (openColorPanelId = v ? rule.id : null)"
                      >
                        <button
                          type="button"
                          class="nc-percent-color-swatch"
                          :style="{ backgroundColor: rule.color }"
                          data-testid="nc-percent-color-rule-swatch"
                        >
                          <GeneralIcon icon="chevronDown" class="w-3 h-3 text-white" />
                        </button>
                        <template #overlay>
                          <div @click.stop>
                            <NcColorPanel
                              :model-value="rule.color"
                              @update:model-value="(hex: string) => patchRule(rule.id, { color: hex })"
                              @escape="openColorPanelId = null"
                            />
                          </div>
                        </template>
                      </NcDropdown>

                      <span class="flex-1 truncate text-bodyDefaultSm text-nc-content-gray">{{ ruleSummary(rule) }}</span>

                      <NcTooltip :title="$t('general.duplicate')">
                        <NcButton
                          size="xsmall"
                          icon-only
                          type="text"
                          data-testid="nc-percent-color-rule-duplicate"
                          @click="duplicateRule(rule)"
                        >
                          <template #icon><GeneralIcon icon="duplicate" class="w-3.5 h-3.5" /></template>
                        </NcButton>
                      </NcTooltip>
                      <NcTooltip :title="$t('general.delete')">
                        <NcButton
                          size="xsmall"
                          icon-only
                          type="text"
                          data-testid="nc-percent-color-rule-delete"
                          @click="removeRule(rule.id)"
                        >
                          <template #icon><GeneralIcon icon="delete" class="w-3.5 h-3.5" /></template>
                        </NcButton>
                      </NcTooltip>
                      <GeneralIcon icon="ncDrag" class="nc-percent-color-drag w-4 h-4 text-nc-content-gray-muted cursor-grab" />
                    </div>

                    <div
                      v-for="(condition, index) in rule.conditions"
                      :key="condition.id"
                      class="flex items-center gap-2 pl-8 pr-6"
                    >
                      <div class="w-16 flex-none">
                        <span v-if="index === 0" class="text-bodyDefaultSm text-nc-content-gray pl-1">{{
                          $t('labels.where')
                        }}</span>
                        <!-- One operator per rule: only the second row edits it, later rows mirror it. -->
                        <NcTooltip v-else :disabled="index <= 1" placement="top" class="w-full">
                          <template #title>{{ $t('labels.fieldEditor.logicalOpSetOnSecondRule') }}</template>
                          <NcSelect
                            dropdown-class-name="nc-field-editor-menu"
                            :value="rule.logical_op ?? 'and'"
                            :disabled="index > 1"
                            class="w-full nc-select-shadow"
                            data-testid="nc-percent-color-logical-op"
                            @change="(v: 'and' | 'or') => patchRule(rule.id, { logical_op: v })"
                          >
                            <NcSelectOption value="and">{{ $t('general.and').toLowerCase() }}</NcSelectOption>
                            <NcSelectOption value="or">{{ $t('general.or').toLowerCase() }}</NcSelectOption>
                          </NcSelect>
                        </NcTooltip>
                      </div>

                      <NcSelect
                        dropdown-class-name="nc-field-editor-menu"
                        :value="condition.comparison_op"
                        class="w-16 flex-none nc-select-shadow"
                        data-testid="nc-percent-color-op"
                        @change="(op: ProgressColorOperator) => onOperatorChange(rule, condition.id, op)"
                      >
                        <NcSelectOption v-for="op of operatorOptions" :key="op.value" :value="op.value">
                          {{ op.label }}
                        </NcSelectOption>
                      </NcSelect>

                      <label class="nc-percent-color-value">
                        <input
                          type="number"
                          :value="displayValue(condition)"
                          :placeholder="$t('placeholder.enterAValue')"
                          data-testid="nc-percent-color-value"
                          @input="(e) => onValueInput(rule, condition.id, (e.target as HTMLInputElement).value)"
                          @blur="valueDraft = null"
                        />
                        <span class="text-nc-content-gray-subtle">%</span>
                      </label>

                      <NcButton
                        size="xsmall"
                        icon-only
                        type="text"
                        data-testid="nc-percent-color-condition-delete"
                        @click="removeCondition(rule, condition.id)"
                      >
                        <template #icon><GeneralIcon icon="delete" class="w-3.5 h-3.5" /></template>
                      </NcButton>
                    </div>

                    <div class="pl-8">
                      <NcButton
                        size="xsmall"
                        type="text"
                        data-testid="nc-percent-color-add-condition"
                        @click="addCondition(rule)"
                      >
                        <div class="flex items-center gap-1">
                          <GeneralIcon icon="plus" class="w-3.5 h-3.5" />
                          {{ $t('activity.addCondition') }}
                        </div>
                      </NcButton>
                    </div>
                  </div>
                </template>
              </Draggable>

              <div
                v-if="meta.progress_color"
                class="rounded-lg border-1 border-nc-border-gray-medium p-2 flex items-center gap-2"
                data-testid="nc-percent-color-default"
              >
                <NcDropdown
                  :visible="openColorPanelId === 'default'"
                  placement="bottomLeft"
                  @update:visible="(v: boolean) => (openColorPanelId = v ? 'default' : null)"
                >
                  <button type="button" class="nc-percent-color-swatch" :style="{ backgroundColor: meta.progress_color }">
                    <GeneralIcon icon="chevronDown" class="w-3 h-3 text-white" />
                  </button>
                  <template #overlay>
                    <div @click.stop>
                      <NcColorPanel
                        :model-value="meta.progress_color"
                        @update:model-value="setDefaultColor"
                        @escape="openColorPanelId = null"
                      />
                    </div>
                  </template>
                </NcDropdown>
                <span class="flex-1 text-bodyDefaultSm text-nc-content-gray">
                  {{ rules.length ? $t('labels.otherwise') : $t('labels.defaultColor') }}
                </span>
                <NcButton
                  size="xsmall"
                  type="text"
                  icon-only
                  data-testid="nc-percent-color-default-delete"
                  @click="setDefaultColor()"
                >
                  <template #icon><GeneralIcon icon="delete" class="w-3.5 h-3.5" /></template>
                </NcButton>
              </div>
            </div>

            <div class="px-2 pb-2 flex items-center gap-1 border-t-1 border-nc-border-gray-light pt-2">
              <NcTooltip :disabled="!hasIncomplete" placement="top">
                <template #title>{{ $t('labels.fieldEditor.completeRuleFirst') }}</template>
                <NcButton
                  size="small"
                  type="text"
                  :disabled="hasIncomplete"
                  data-testid="nc-percent-color-add-rule"
                  @click="addRule"
                >
                  <div class="flex items-center gap-1">
                    <GeneralIcon icon="plus" class="w-4 h-4" />
                    {{ $t('labels.addColor') }}
                  </div>
                </NcButton>
              </NcTooltip>
              <NcButton
                v-if="!meta.progress_color"
                size="small"
                type="text"
                data-testid="nc-percent-color-set-default"
                @click="setDefaultColor(themeV3Colors.blue['500'])"
              >
                <div class="flex items-center gap-1">
                  <GeneralIcon icon="plus" class="w-4 h-4" />
                  {{ $t('labels.setDefaultColor') }}
                </div>
              </NcButton>
            </div>
          </div>
        </template>
      </NcDropdown>
    </NcTooltip>
  </div>
</template>

<style lang="scss" scoped>
.nc-percent-color-trigger {
  @apply w-full h-8 pl-[11px] pr-[9px] rtl:pl-[9px] rtl:pr-[11px] flex items-center gap-2 rounded-lg border-1 border-nc-border-gray-medium bg-nc-bg-default text-sm transition-colors;

  &:not(.is-disabled):hover {
    @apply border-nc-border-brand;
  }

  &.is-disabled {
    @apply bg-nc-bg-gray-extralight cursor-not-allowed;
  }
}

.nc-percent-color-value {
  @apply h-8 flex-1 min-w-0 px-3 flex items-center gap-1 rounded-lg border-1 border-nc-border-gray-medium bg-nc-bg-default shadow-input text-sm cursor-text transition-shadow;

  &:hover {
    @apply shadow-input-hover;
  }

  &:focus-within {
    @apply border-nc-border-brand shadow-selected;
  }

  input {
    @apply flex-1 min-w-0 h-full !p-0 !border-0 !rounded-none !shadow-none !ring-0 bg-transparent outline-none text-sm text-nc-content-gray;
    -moz-appearance: textfield;

    &::-webkit-outer-spin-button,
    &::-webkit-inner-spin-button {
      @apply appearance-none m-0;
    }
  }
}

.nc-percent-color-swatch {
  @apply w-6 h-6 flex-none rounded-md flex items-center justify-center;
}
</style>
