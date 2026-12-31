import type { ColumnType, TableType, TemplateCardType, ViewTypes } from 'nocodb-sdk'
import type { WorkflowNodeTint } from '~/utils/workflowUtils'
import type { OnboardingAiKey, OnboardingStarterKey } from '~/utils/onboardingUtils'

export interface OnboardingGoal {
  /** What they said, typed or picked. */
  text: string
  /** Name for the project when there is no template to take one from. */
  title: string
  starter?: OnboardingStarterKey
}

export interface OnboardingProject {
  baseId: string
  title: string
}

/** A table as the build screen draws it. */
export interface OnboardingTable {
  id: string
  title: string
  fields: ColumnType[]
  views: { title: string; type: ViewTypes }[]
  /** Its opening records, by field title. */
  rows: Record<string, unknown>[]
  /** How many there are in all, once the server has said. */
  total?: number
  /** As the server has it, for cells that need more than their column. */
  table?: TableType
}

/** A workflow as the build screen draws it. */
export interface OnboardingWorkflow {
  isLive: boolean
  steps: {
    id: string
    title: string
    /** What sort of step it is, in the editor's words. */
    kind?: string
    icon?: string
    tint?: WorkflowNodeTint
  }[]
  /** By step id; the label is the branch. */
  links: { from: string; to: string; label?: string }[]
}

/** A dashboard widget as the build screen draws it. */
export interface OnboardingWidget {
  id: string
  title: string
  /** `metric`, `chart`, `view`, `text`… */
  type: string
  /** `bar`, `line`, `pie`, `donut`… */
  chart?: string
  tableId?: string
  /** What a metric shows. */
  value?: string | number
  /** What a chart shows. */
  points: { label: string; value: number }[]
  /** On a grid of 12 columns. */
  position: { x: number; y: number; w: number; h: number }
}

/** What a build makes besides tables. Its page opens empty until there is something to put on it. */
export interface OnboardingMade {
  kind: 'app' | 'interfaces' | 'workflow' | 'agent'
  title: string
  id?: string
  /** NocoAI is still at it. */
  isBusy?: boolean
  workflow?: OnboardingWorkflow
  pages?: { id: string; title: string; isOpen: boolean }[]
  /** The open page's. */
  groups?: { id: string; title?: string; widgets: OnboardingWidget[] }[]
  /** An agent's. */
  description?: string
  prompts?: string[]
}

/** The first project onboarding makes. CE has no template catalog and no NocoAI, so it is an empty one. */
export const useOnboardingProject = () => {
  const basesStore = useBases()

  const { isUIAllowed } = useRoles()

  const templates = ref<TemplateCardType[]>([])

  const hasAi = ref(false)

  /** Whether an AI tool can be connected right after, from the `?mcp=` guides. */
  const canConnectAi = ref(false)

  const canCreate = computed(() => isUIAllowed('baseCreate'))

  async function prepare() {}

  function findTemplate(_goal: OnboardingGoal): TemplateCardType | undefined {
    return undefined
  }

  async function createFromTemplate(
    _template: TemplateCardType,
    _title: string,
    _isLeaving: Ref<boolean>,
  ): Promise<OnboardingProject | undefined> {
    return undefined
  }

  async function loadTables(_baseId: string): Promise<OnboardingTable[]> {
    return []
  }

  async function createEmpty({ title }: OnboardingGoal): Promise<OnboardingProject> {
    const base = await basesStore.createProject({ title })

    return { baseId: base.id!, title: base.title! }
  }

  /** Hands the goal to NocoAI, which builds it on its own full screen, starting from `base` when there is one. */
  async function buildWithAi(_goal: OnboardingGoal, _options: { base?: OnboardingProject; ai?: OnboardingAiKey } = {}) {}

  async function open({ baseId }: OnboardingProject, _options: { guide?: string } = {}) {
    await basesStore.navigateToProject({ baseId })
  }

  return {
    templates,
    hasAi,
    canConnectAi,
    canCreate,
    prepare,
    findTemplate,
    createFromTemplate,
    loadTables,
    createEmpty,
    buildWithAi,
    open,
  }
}
