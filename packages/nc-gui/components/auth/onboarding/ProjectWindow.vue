<script lang="ts" setup>
import { ViewTypes } from 'nocodb-sdk'
import type { OnboardingMade, OnboardingTable } from '~/composables/useOnboardingProject'

/** The project on his desk, drawn as the NocoDB window it will open in. Only for show: nothing in it can be used. */
interface Props {
  title: string
  /** The project's own, once it has one. */
  iconColor?: string
  tables: OnboardingTable[]
  /** The table on screen; the first one without it. */
  activeId?: string
  /** Something is still being written to it. */
  isBusy?: boolean
  /** What is built besides tables; the rail names nothing they aren't getting. */
  made?: OnboardingMade
}

const props = defineProps<Props>()

const MAX_FIELDS = 8

const ROWS = 20

/** Columns drawn before the first table is there. */
const GHOST_FIELDS = [58, 44, 66, 38, 52, 46, 60, 40]

const GHOST_TABLES = [62, 44, 54]

const RAIL = {
  app: { icon: 'ncApp', label: 'objects.apps' },
  interfaces: { icon: 'ncLayout', label: 'labels.railClassicApps' },
  workflow: { icon: 'ncAutomation', label: 'labels.railWorkflows' },
  agent: { icon: 'ncAgent', label: 'general.agents' },
} as const

const active = computed(() => props.tables.find(({ id }) => id === props.activeId) ?? props.tables[0])

const fields = computed(() => (active.value?.fields ?? []).slice(0, MAX_FIELDS))

const rail = computed(() => props.made && RAIL[props.made.kind])

/** An app has its own screens, so the tables stay up while it is built. */
const isMadeOpen = computed(() => !!props.made && props.made.kind !== 'app')

/** Nothing at all to show yet. */
const isGhost = computed(() => !!props.isBusy && !active.value)

/** Moving bars stand in for records until the first real one. */
const hasBars = computed(() => !!props.isBusy && !active.value?.rows.length)

/** The light runs across the sheet, from its top left corner. */
function barStyle(row: number, column: number) {
  return { width: `${34 + ((row * 31 + column * 23) % 44)}%`, animationDelay: `${column * 130 + row * 55}ms` }
}
</script>

<template>
  <div class="nc-ob-project">
    <div v-if="$slots.default" class="nc-ob-project-bar"><slot /></div>

    <div class="nc-ob-win" aria-hidden="true">
      <div class="nc-ob-win-rail">
        <GeneralIcon icon="nocodb1" class="nc-ob-win-logo" />
        <div class="nc-ob-win-rail-item" :class="{ 'nc-ob-win-on': !isMadeOpen }">
          <span><GeneralIcon icon="ncTable" /></span>{{ $t('general.data') }}
        </div>
        <div v-if="rail && made" class="nc-ob-win-rail-item nc-ob-win-pop" :class="{ 'nc-ob-win-on': isMadeOpen }">
          <span>
            <i v-if="made.isBusy" class="nc-ob-win-spin" />
            <GeneralIcon v-else :icon="rail.icon" />
          </span>
          {{ $t(rail.label) }}
        </div>
        <hr />
        <div class="nc-ob-win-rail-item">
          <span><GeneralIcon icon="ncSettings" /></span>{{ $t('labels.settings') }}
        </div>
      </div>

      <div class="nc-ob-win-side">
        <div class="nc-ob-win-side-head">
          <GeneralProjectIcon :color="iconColor" class="!w-4.5 !h-4.5" />
          <b>{{ title }}</b>
        </div>

        <template v-if="isMadeOpen && made && rail">
          <div class="nc-ob-win-node" :class="{ 'nc-ob-win-sel': !made.pages?.length }">
            <GeneralIcon :icon="rail.icon" />
            <em>{{ made.title }}</em>
          </div>
          <div
            v-for="page of made.pages"
            :key="page.id"
            class="nc-ob-win-node nc-ob-win-view nc-ob-win-pop"
            :class="{ 'nc-ob-win-sel': page.isOpen }"
          >
            <em>{{ page.title }}</em>
          </div>
        </template>

        <template v-else>
          <template v-if="isGhost">
            <div v-for="(width, i) of GHOST_TABLES" :key="i" class="nc-ob-win-node">
              <GeneralIcon icon="table" class="opacity-40" />
              <u :style="{ width: `${width}%`, animationDelay: `${i * 160}ms` }" />
            </div>
          </template>

          <template v-for="table of tables" :key="table.id">
            <div class="nc-ob-win-node nc-ob-win-pop" :class="{ 'nc-ob-win-sel': table === active && !table.views.length }">
              <i v-if="isBusy && table === active" class="nc-ob-win-spin" />
              <GeneralIcon v-else icon="table" />
              <em>{{ table.title }}</em>
            </div>
            <template v-if="table === active && table.views.length">
              <div class="nc-ob-win-node nc-ob-win-view nc-ob-win-sel nc-ob-win-pop">
                <component :is="viewIcons[ViewTypes.GRID]?.icon" :style="{ color: viewIcons[ViewTypes.GRID]?.color }" />
                <em>{{ table.title }}</em>
              </div>
              <div v-for="view of table.views" :key="view.title" class="nc-ob-win-node nc-ob-win-view nc-ob-win-pop">
                <component :is="viewIcons[view.type]?.icon" :style="{ color: viewIcons[view.type]?.color }" />
                <em>{{ view.title }}</em>
              </div>
            </template>
          </template>
        </template>
      </div>

      <div class="nc-ob-win-pane">
        <div class="nc-ob-win-crumbs">
          <GeneralProjectIcon :color="iconColor" class="!w-4.5 !h-4.5" />
          <template v-if="isMadeOpen || active">
            <span>/</span>
            <b>{{ isMadeOpen ? made?.title : active?.title }}</b>
          </template>
          <u v-else-if="isGhost" class="w-30" />
        </div>

        <LazyAuthOnboardingWorkflow v-if="made?.kind === 'workflow'" :workflow="made.workflow" :is-busy="made.isBusy" />

        <LazyAuthOnboardingInterface v-else-if="made?.kind === 'interfaces'" :made="made" :tables="tables" />

        <LazyAuthOnboardingAgent v-else-if="made?.kind === 'agent'" :made="made" />

        <template v-else>
          <div class="nc-ob-win-tools">
            <span><GeneralIcon icon="fields" />{{ $t('objects.fields') }}</span>
            <span><GeneralIcon icon="filter" />{{ $t('activity.filter') }}</span>
            <span><GeneralIcon icon="group" />{{ $t('activity.group') }}</span>
            <span><GeneralIcon icon="sort" />{{ $t('activity.sort') }}</span>
          </div>

          <div class="nc-ob-win-sheet">
            <div class="nc-ob-win-num">
              <div class="nc-ob-win-h" />
              <div v-for="row of ROWS" :key="row" class="nc-ob-win-r">
                {{ hasBars || row <= (active?.rows.length ?? 0) ? row : '' }}
              </div>
            </div>
            <template v-if="isGhost">
              <div v-for="(width, c) of GHOST_FIELDS" :key="c" class="nc-ob-win-field">
                <div class="nc-ob-win-h"><u :style="{ width: `${width}%`, animationDelay: `${c * 130}ms` }" /></div>
                <div v-for="row of ROWS" :key="row" class="nc-ob-win-r"><u :style="barStyle(row, c)" /></div>
              </div>
            </template>

            <div v-for="(field, c) of fields" :key="`${active?.title}:${field.title}`" class="nc-ob-win-field nc-ob-win-pop">
              <div class="nc-ob-win-h">
                <component :is="getUIDTIcon(field.uidt)" v-if="field.uidt && getUIDTIcon(field.uidt)" />
                <em>{{ field.title }}</em>
              </div>
              <div v-for="row of ROWS" :key="row" class="nc-ob-win-r">
                <u v-if="hasBars" :style="barStyle(row, c)" />
                <AuthOnboardingCell
                  v-else-if="active?.rows[row - 1]"
                  class="nc-ob-win-pop"
                  :column="field"
                  :value="active.rows[row - 1]?.[field.title!]"
                  :table="active.table"
                />
              </div>
            </div>
            <div class="nc-ob-win-rest">
              <div class="nc-ob-win-h" />
              <div v-for="row of ROWS" :key="row" class="nc-ob-win-r" />
            </div>

            <div v-if="active?.rows.length" class="nc-ob-win-count">
              {{ $t('labels.onboarding.countRecords', active.total ?? active.rows.length) }}
            </div>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style lang="scss">
// Out of scope to beat the scene's own typeface: inside the window it is the app's.
.nc-ob .nc-ob-win,
.nc-ob .nc-ob-win * {
  font-family: Inter, sans-serif;
}
</style>

<style lang="scss" scoped>
.nc-ob-project {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  color: var(--ink);
}

.nc-ob-project-bar {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  justify-content: center;
  padding: 26px 16px 22px;
  font-size: 17px;
  border-bottom: 1px solid #e7e7e9;

  :slotted(p) {
    flex: 1 0 100%;
    max-height: 30vh;
    margin: 0 0 6px;
    overflow-y: auto;
    color: var(--sub);
    text-align: center;
    text-wrap: balance;
    white-space: pre-line;
  }

  :slotted(.nc-ob-cta) {
    height: 64px;
  }
}

// Sizes and colours of the running app in its light theme, whatever theme they use: the scene is always light.
.nc-ob-win {
  display: grid;
  flex: 1;
  grid-template-columns: 54px 260px minmax(0, 1fr);
  min-height: 0;
  overflow: hidden;
  font-size: 13px;
  font-weight: 600;
  line-height: 16px;
  color: #374151;
  letter-spacing: 0;

  svg {
    flex: none;
    width: 16px;
    height: 16px;
  }

  em {
    min-width: 0;
    overflow: hidden;
    font-style: normal;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  u {
    flex: none;
    height: 8px;
    background: #eeeff2;
    border-radius: 4px;
  }
}

.nc-ob-win-rail {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-top: 10px;
  color: #6a7184;
  border-right: 1px solid #e7e7e9;

  hr {
    width: 32px;
    margin: 0 0 10px;
    border: 0;
    border-top: 1px solid #e7e7e9;
  }

  .nc-ob-win-logo {
    width: 28px;
    height: 28px;
    margin-bottom: 18px;
  }
}

.nc-ob-win-rail-item {
  position: relative;
  display: grid;
  justify-items: center;
  width: 100%;
  margin-bottom: 14px;
  font-size: 10px;
  line-height: 12.5px;
  text-align: center;

  span {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 8px;
  }

  &.nc-ob-win-on {
    font-weight: 700;
    color: #36f;

    span {
      background: #d4deff;
    }

    &::before {
      position: absolute;
      top: 5px;
      left: 0;
      width: 4px;
      height: 22px;
      content: '';
      background: #36f;
      border-radius: 0 3px 3px 0;
    }
  }
}

.nc-ob-win-side {
  overflow: hidden;
  border-right: 1px solid #e7e7e9;
}

.nc-ob-win-side-head {
  display: flex;
  gap: 10px;
  align-items: center;
  height: 48px;
  padding: 0 12px;
  margin-bottom: 6px;
  border-bottom: 1px solid #e7e7e9;

  b {
    overflow: hidden;
    font-size: 16px;
    font-weight: 700;
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.nc-ob-win-node {
  display: flex;
  gap: 8px;
  align-items: center;
  height: 28px;
  padding: 0 12px;
  margin: 2px 4px 0;
  border-radius: 6px;

  > svg {
    color: #6a7184;
  }

  &.nc-ob-win-view {
    padding-left: 34px;
  }

  &.nc-ob-win-sel {
    color: #2952cc;
    background: #f0f3ff;
  }
}

.nc-ob-win-spin {
  flex: none;
  width: 16px;
  height: 16px;
  border: 2px solid #e7e7e9;
  border-top-color: #36f;
  border-radius: 50%;
}

.nc-ob-win-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  background: #f9f9fa;
}

.nc-ob-win-crumbs,
.nc-ob-win-tools {
  display: flex;
  flex: none;
  align-items: center;
  white-space: nowrap;
  background: #fff;
  border-bottom: 1px solid #e7e7e9;
}

.nc-ob-win-crumbs {
  gap: 8px;
  height: 48px;
  padding: 0 16px;
  font-size: 14px;
  color: #6a7184;

  b {
    overflow: hidden;
    font-weight: 600;
    color: #1f293a;
    text-overflow: ellipsis;
  }
}

.nc-ob-win-tools {
  gap: 26px;
  height: 44px;
  padding: 0 18px;

  span {
    display: flex;
    gap: 8px;
    align-items: center;
  }
}

.nc-ob-win-sheet {
  position: relative;
  display: flex;
  flex: 1;
  overflow: hidden;
}

.nc-ob-win-num {
  flex: none;
  width: 64px;
}

.nc-ob-win-field {
  flex: none;
  width: 200px;
}

.nc-ob-win-rest {
  flex: 1;
  min-width: 0;
}

.nc-ob-win-h,
.nc-ob-win-r {
  display: flex;
  gap: 6px;
  align-items: center;
  height: 32px;
  padding: 0 10px;
  overflow: hidden;
  white-space: nowrap;
  border: solid #e7e7e9;
  border-width: 0 1px 1px 0;
}

.nc-ob-win-h {
  font-size: 12px;
  color: #6a7184;
  background: #f4f4f5;
}

.nc-ob-win-r {
  font-weight: 400;
  background: #fff;
}

.nc-ob-win-num .nc-ob-win-r {
  color: #6a7184;
}

.nc-ob-win-count {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 36px;
  padding: 10px 12px;
  font-size: 12px;
  font-weight: 500;
  color: #6a7184;
  background: #f9f9fa;
  border-top: 1px solid #e7e7e9;
}

@media (max-width: 900px) {
  .nc-ob-win {
    grid-template-columns: minmax(0, 1fr);
  }

  .nc-ob-win-rail,
  .nc-ob-win-side {
    display: none;
  }
}

@media (max-width: 640px) {
  .nc-ob-project-bar {
    padding: 22px 14px 18px;

    :slotted(.nc-ob-cta) {
      width: 100%;
      height: 56px;
      padding: 0 14px;
      font-size: 17px;
    }
  }

  .nc-ob-win-field {
    width: 150px;
  }

  .nc-ob-win-num {
    width: 44px;
  }

  .nc-ob-win-tools {
    gap: 24px;
    padding: 0 14px;
    font-size: 0;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .nc-ob-win-spin {
    animation: nc-ob-win-spin 0.8s linear infinite;
  }

  .nc-ob-win u {
    animation: nc-ob-win-glow 1.8s infinite both;
  }

  .nc-ob-win-pop {
    animation: nc-ob-win-pop 0.32s backwards cubic-bezier(0.2, 0.9, 0.25, 1);
    animation-delay: calc(var(--i, 0) * 90ms);
  }

  @keyframes nc-ob-win-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes nc-ob-win-glow {
    0%,
    60%,
    100% {
      background: #eeeff2;
    }

    25% {
      background: #d3d5dc;
    }
  }

  @keyframes nc-ob-win-pop {
    from {
      opacity: 0;
      translate: 0 14px;
    }
  }
}
</style>
