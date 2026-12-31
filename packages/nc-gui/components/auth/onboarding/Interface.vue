<script lang="ts" setup>
import type { OnboardingMade, OnboardingTable, OnboardingWidget } from '~/composables/useOnboardingProject'

/** The classic app as it opens, its widgets arriving one by one. Only for show, like the window around it. */
interface Props {
  made: OnboardingMade
  /** Where embedded views get their records. */
  tables: OnboardingTable[]
}

const props = defineProps<Props>()

const COLORS = CHART_PALETTES.default!

/** More slices or bars than this don't read at this size. */
const MAX_POINTS = 6

const MAX_FIELDS = 5

const groups = computed(() => {
  let index = 0

  return (props.made.groups ?? []).map((group) => ({
    ...group,
    widgets: group.widgets.map((widget) => ({ ...widget, index: index++, ...toChart(widget), sheet: toSheet(widget) })),
  }))
})

function toChart({ points, chart }: OnboardingWidget) {
  const shown = points.slice(0, MAX_POINTS)
  const top = Math.max(1, ...shown.map(({ value }) => value))
  const sum = shown.reduce((total, { value }) => total + value, 0) || 1

  let from = 0
  const slices = shown.map(({ label, value }, i) => {
    const share = (value / sum) * 100
    const slice = { label, share, from, height: (value / top) * 100, color: COLORS[i % COLORS.length]! }
    from += share

    return slice
  })

  return {
    slices,
    isRound: chart === 'pie' || chart === 'donut',
    line: slices.map(({ height }, i) => `${(i / Math.max(1, slices.length - 1)) * 100},${98 - height * 0.92}`).join(' '),
  }
}

function toSheet({ type, tableId }: OnboardingWidget) {
  const table = type === 'view' ? props.tables.find(({ id }) => id === tableId) : undefined

  return table && { fields: table.fields.slice(0, MAX_FIELDS), rows: table.rows, table: table.table }
}
</script>

<template>
  <div class="nc-ob-itf">
    <div class="nc-ob-itf-app">
      <div class="nc-ob-itf-nav">
        <b><GeneralIcon icon="nocodb1Dark" />{{ made.title }}</b>
        <span v-for="page of made.pages" :key="page.id" :class="{ 'nc-ob-itf-nav-on': page.isOpen }">{{ page.title }}</span>
      </div>

      <div class="nc-ob-itf-page">
        <!-- NocoAI is still writing it. -->
        <div v-if="!groups.length" class="nc-ob-itf-group nc-ob-itf-grid nc-ob-itf-wait">
          <div v-for="i of 4" :key="i" class="nc-ob-itf-widget nc-ob-itf-metric" style="--w: 3; --h: 2"><u /><u /></div>
          <div v-for="i of 2" :key="`chart-${i}`" class="nc-ob-itf-widget" style="--w: 6; --h: 5"><u /></div>
        </div>

        <div v-for="group of groups" :key="group.id" class="nc-ob-itf-group">
          <h4 v-if="group.title">{{ group.title }}</h4>
          <div class="nc-ob-itf-grid">
            <div
              v-for="{ id, index, title, type, chart, value, slices, isRound, line, sheet, position } of group.widgets"
              :key="id"
              class="nc-ob-itf-widget nc-ob-itf-in"
              :class="`nc-ob-itf-${type}`"
              :style="{
                '--i': index,
                '--w': position.w,
                '--h': position.h,
                '--area': `${position.y + 1} / ${position.x + 1} / span ${position.h} / span ${position.w}`,
              }"
            >
              <strong v-if="type !== 'divider'">{{ title }}</strong>
              <em v-if="type === 'metric'">{{ value ?? '–' }}</em>

              <template v-if="isRound">
                <svg viewBox="0 0 100 100" class="nc-ob-itf-pie">
                  <circle
                    v-for="slice of slices"
                    :key="slice.label"
                    cx="50"
                    cy="50"
                    :r="chart === 'pie' ? 24 : 38"
                    pathLength="100"
                    :stroke="slice.color"
                    :stroke-width="chart === 'pie' ? 48 : 20"
                    :stroke-dasharray="`${slice.share} 100`"
                    :stroke-dashoffset="-slice.from"
                  />
                </svg>
                <div class="nc-ob-itf-legend">
                  <span v-for="slice of slices" :key="slice.label"
                    ><i :style="{ background: slice.color }" />{{ slice.label }}</span
                  >
                </div>
              </template>

              <template v-else-if="chart === 'line'">
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" class="nc-ob-itf-line"><polyline :points="line" /></svg>
                <div class="nc-ob-itf-ends">
                  <span>{{ slices[0]?.label }}</span>
                  <span v-if="slices.length > 1">{{ slices[slices.length - 1]?.label }}</span>
                </div>
              </template>

              <div v-else-if="type === 'chart'" class="nc-ob-itf-bars">
                <div v-for="slice of slices" :key="slice.label">
                  <i :style="{ height: `${slice.height}%` }" />
                  <span>{{ slice.label }}</span>
                </div>
              </div>

              <div v-else-if="sheet" class="nc-ob-itf-sheet">
                <div>
                  <span v-for="field of sheet.fields" :key="field.id">{{ field.title }}</span>
                </div>
                <div v-for="(row, r) of sheet.rows" :key="r">
                  <span v-for="field of sheet.fields" :key="field.id">
                    <AuthOnboardingCell :column="field" :value="row[field.title!]" :table="sheet.table" />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.nc-ob-itf {
  flex: 1;
  min-height: 0;
  padding: 16px 16px 0;
  overflow: hidden;
  background: #f4f4f5;

  svg {
    width: auto;
    height: auto;
  }
}

.nc-ob-itf-app {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr);
  height: 100%;
  overflow: hidden;
  background: #fff;
  border: 1px solid #e7e7e9;
  border-bottom: 0;
  border-radius: 12px 12px 0 0;
}

.nc-ob-itf-nav {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 16px 12px;
  overflow: hidden;
  color: rgb(255 255 255 / 75%);
  background: #6a7184;

  b {
    display: flex;
    gap: 10px;
    align-items: center;
    margin-bottom: 10px;
    overflow: hidden;
    font-size: 15px;
    font-weight: 700;
    line-height: 20px;
    color: #fff;
  }

  b svg {
    width: 24px;
    height: 24px;
  }

  span {
    height: 28px;
    padding: 6px 10px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    border-radius: 6px;
  }

  .nc-ob-itf-nav-on {
    color: #fff;
    background: #4a5268;
  }
}

.nc-ob-itf-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  padding: 16px;
  overflow: hidden;
}

.nc-ob-itf-group {
  flex: none;
  padding: 16px;
  border: 1px solid #e7e7e9;
  border-radius: 8px;

  h4 {
    margin: 0 0 12px;
    font-size: 16px;
    font-weight: 700;
    line-height: 24px;
    color: #1f293a;
  }
}

.nc-ob-itf-grid {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  grid-auto-rows: 46px;
  gap: 10px;
}

.nc-ob-itf-widget {
  display: flex;
  grid-area: var(--area, span var(--h) / span var(--w));
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 14px 16px;
  overflow: hidden;
  border: 1px solid #e7e7e9;
  border-radius: 12px;

  strong {
    flex: none;
    overflow: hidden;
    font-size: 14px;
    font-weight: 600;
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  em {
    font-style: normal;
    font-size: 32px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 38px;
    color: #4a5268;
  }

  u {
    flex: none;
    width: 60%;
    height: 12px;
    background: #eeeff2;
    border-radius: 6px;
  }
}

.nc-ob-itf-text {
  justify-content: center;
  border-color: transparent;
}

.nc-ob-itf-divider {
  align-self: center;
  height: 1px;
  padding: 0;
  background: #e7e7e9;
  border: 0;
}

.nc-ob-itf .nc-ob-itf-pie {
  flex: 1;
  width: 100%;
  min-height: 0;

  circle {
    fill: none;
    transform: rotate(-90deg);
    transform-origin: 50px 50px;
  }
}

.nc-ob-itf-legend {
  display: flex;
  flex: none;
  gap: 14px;
  justify-content: center;
  overflow: hidden;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;

  span {
    display: flex;
    gap: 6px;
    align-items: center;
  }

  i {
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }
}

.nc-ob-itf .nc-ob-itf-line {
  flex: 1;
  width: 100%;
  min-height: 0;
  background: repeating-linear-gradient(#e7e7e9 0 1px, transparent 1px 25%);

  polyline {
    fill: none;
    stroke: #2a78d6;
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
  }
}

.nc-ob-itf-ends {
  display: flex;
  flex: none;
  justify-content: space-between;
  font-size: 11px;
  font-weight: 500;
  color: #6a7184;
}

.nc-ob-itf-bars {
  display: flex;
  flex: 1;
  gap: 12px;
  min-height: 0;

  > div {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 6px;
    justify-content: flex-end;
    min-width: 0;
  }

  i {
    flex: none;
    max-height: calc(100% - 22px);
    background: #2a78d6;
    border-radius: 4px 4px 0 0;
  }

  span {
    flex: none;
    overflow: hidden;
    font-size: 11px;
    font-weight: 500;
    color: #6a7184;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.nc-ob-itf-sheet {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  border: 1px solid #e7e7e9;
  border-radius: 8px;

  > div {
    display: flex;
    height: 32px;
    font-weight: 400;
    border-bottom: 1px solid #e7e7e9;
  }

  > div:first-child {
    font-size: 12px;
    font-weight: 600;
    color: #6a7184;
    background: #f4f4f5;
  }

  > div > span {
    display: flex;
    flex: 1 0 110px;
    align-items: center;
    padding: 0 10px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    border-right: 1px solid #e7e7e9;
  }
}

@media (max-width: 900px) {
  .nc-ob-itf {
    padding: 10px 10px 0;
  }

  .nc-ob-itf-app {
    grid-template-columns: minmax(0, 1fr);
  }

  .nc-ob-itf-nav {
    display: none;
  }

  .nc-ob-itf-page {
    padding: 10px;
  }
}

@media (max-width: 640px) {
  .nc-ob-itf-widget {
    grid-area: span var(--h) / span 12;
  }

  .nc-ob-itf-metric {
    grid-column: span 6;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .nc-ob-itf-in {
    animation: nc-ob-itf-in 0.4s backwards cubic-bezier(0.2, 0.9, 0.25, 1);
    animation-delay: calc(var(--i, 0) * 160ms);
  }

  .nc-ob-itf-wait {
    animation: nc-ob-itf-wait 1.4s infinite alternate ease-in-out;
  }

  @keyframes nc-ob-itf-in {
    from {
      opacity: 0;
      translate: 0 14px;
      scale: 0.97;
    }
  }

  @keyframes nc-ob-itf-wait {
    to {
      opacity: 0.5;
    }
  }
}
</style>
