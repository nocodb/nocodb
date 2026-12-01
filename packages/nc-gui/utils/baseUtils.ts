import type { BaseType, SourceType } from 'nocodb-sdk'
import { ManagedAppCategory, parseProp } from 'nocodb-sdk'
import { getI18n } from '~/plugins/a.i18n'

const isDefaultBase = (source: SourceType) => source.is_meta

/**
 * The base's own source. Flagged internal where the flags are set — but bases
 * exist whose default source carries neither (nothing guarantees them), so fall
 * back to the absence of an alias: that source has no name of its own, which is
 * why the UI labels it "Default".
 *
 * `alias` is nullable, so an unnamed external source also matches. That is
 * deliberate: a base created with `external: true` has no internal source at
 * all, and its unnamed source is the only thing the row can describe. What must
 * not happen is such a source displacing a REAL default — `baseOwnSourceIndex`
 * prevents that by preferring a flagged source whenever one exists — which is why
 * this stays module-private: picking THE default out of a list is `baseOwnSourceId`'s
 * job, and every call site that tested sources one by one got it wrong.
 */
const isBaseOwnSource = (source?: SourceType) => !!source && (isDefaultBase(source) || !source.alias)

/**
 * Sources with the base's own default first. The API orders by `order`, which a
 * legacy or repaired base does not always have set correctly, and a lot of UI
 * reads `sources[0]` as "the base's root DB". Normalising once here keeps those
 * readers honest; a base with no default source is returned untouched.
 */
const baseOwnSourceIndex = (sources?: SourceType[]) => {
  if (!sources?.length) return -1
  // Flagged first: `findIndex` takes the earliest match, so a legacy external
  // source that only satisfies the heuristic must not short-circuit ahead of a
  // source that genuinely carries the flags.
  const flagged = sources.findIndex((source) => isDefaultBase(source))
  return flagged !== -1 ? flagged : sources.findIndex((source) => isBaseOwnSource(source))
}

/**
 * Id of the base's own source, or undefined when it has none. Resolved once per
 * base so callers compare identities instead of testing each source in
 * isolation — a per-source predicate mistakes an unnamed EXTERNAL source for the
 * base's own whenever a real flagged default also exists.
 */
const baseOwnSourceId = (sources?: SourceType[]) => {
  const i = baseOwnSourceIndex(sources)
  return i === -1 ? undefined : sources?.[i]?.id
}

/**
 * The source the backend treats as the base's root DB: the own source when there
 * is one, else the first source. Sections (folders) of this source are stored
 * with a null `source_id` (server: `find(isMeta) || sources[0]`), so it is the
 * key for "which group do the base-level folders belong to". On a base with no
 * own source it is an external source, and its folders render under that
 * source's node rather than at the sidebar root.
 */
const baseRootSourceId = (sources?: SourceType[]) => baseOwnSourceId(sources) ?? sources?.[0]?.id

const withDefaultSourceFirst = (sources?: SourceType[]) => {
  if (!sources?.length) return []
  const i = baseOwnSourceIndex(sources)
  return i <= 0 ? [...sources] : [sources[i]!, ...sources.slice(0, i), ...sources.slice(i + 1)]
}

/**
 * Represents the schema prompts for creating various AI base schemas.
 * Each object has a `tag` that identifies the schema type and a `description`
 * that explains its purpose.
 */
export const aiBaseSchemaPrompts: { tag: string; description: string }[] = [
  {
    tag: 'Project Management',
    description: 'Streamline project management by organizing tasks, assigning responsibilities, and tracking progress.',
  },
  {
    tag: 'CRM',
    description: 'Manage customer relationships, monitor leads, and track sales activities with actionable insights.',
  },
  {
    tag: 'Marketing campaigns',
    description: 'Plan, launch, and monitor multi-channel campaigns, while analyzing performance metrics in real-time.',
  },
  {
    tag: 'Content roadmap',
    description:
      'Organize and schedule content across platforms to maintain consistent brand communication and track publishing timelines.',
  },
  {
    tag: 'Resource allocation',
    description:
      'Manage team capacity and optimize resource allocation to ensure efficient project staffing and task distribution.',
  },
  {
    tag: 'Inventory Management',
    description:
      'Track stock levels, sales, and orders to maintain seamless inventory management and avoid stockouts or overstocking.',
  },
  {
    tag: 'Product Roadmap',
    description: 'Visualize product development stages, set priorities, and track progress toward key milestones and deadlines.',
  },
  {
    tag: 'User research',
    description: 'Collect and analyze user feedback to gain valuable insights for improving products and services.',
  },
  {
    tag: 'Application tracking',
    description:
      'Streamline the hiring process by managing candidate applications, scheduling interviews, and tracking hiring outcomes.',
  },
  {
    tag: 'Vendor Management',
    description:
      'Maintain vendor relationships, track contracts, and efficiently manage procurement requests and vendor communications.',
  },
  {
    tag: 'Asset Library',
    description: 'Centralize digital assets like images and videos for easy access, organization, and sharing across teams.',
  },
  {
    tag: 'Event Planning',
    description:
      'Coordinate every aspect of event logistics, from scheduling and budgeting to vendor management and attendee engagement.',
  },
  {
    tag: 'Tickets & requests',
    description:
      'Efficiently manage customer support by organizing and resolving tickets, ensuring timely responses to inquiries.',
  },
]

/**
 * An object that maps schema tags to their corresponding descriptions.
 * This is useful for quickly accessing a description based on the tag.
 *
 * @example
 * aiBaseSchemaPromptsMap['CRM'] // 'Keep track of customers and leads, monitor sales activities, and maintain customer relationships.'
 */
export const aiBaseSchemaPromptsMap = Object.fromEntries(aiBaseSchemaPrompts.map(({ tag, description }) => [tag, description]))

/**
 * An object that maps descriptions to their corresponding tags.
 * This is useful for quickly accessing a tag based on the description.
 *
 * @example
 * aiBaseSchemaPromptsReverseMap['Keep track of customers and leads, monitor sales activities, and maintain customer relationships.'] // 'CRM'
 */
export const aiBaseSchemaPromptsReverseMap = Object.fromEntries(
  Object.entries(aiBaseSchemaPromptsMap).map(([tag, description]) => [description, tag]),
)

export { isDefaultBase, baseOwnSourceIndex, baseOwnSourceId, baseRootSourceId, withDefaultSourceFirst }

export const extractAiBaseCreateQueryParams = (query: any) => {
  const searchQuery = {} as Record<string, string>

  if (query?.basePrompt) {
    searchQuery.basePrompt = query?.basePrompt as string
  }

  if (query?.baseName) {
    searchQuery.baseName = query?.baseName as string
  }

  return searchQuery
}

/** Display label for a stored category key. Legacy freeform values fall back to the raw text. */
export const managedAppCategoryLabel = (key: string) => {
  const trimmed = key.trim()
  if (!trimmed) return ''

  if (!(Object.values(ManagedAppCategory) as string[]).includes(trimmed.toLowerCase())) return trimmed

  const { t } = getI18n().global
  return t(`objects.appCategories.${trimmed.toLowerCase()}`)
}

/** `ManagedAppType.categories` → display labels. */
export const managedAppCategoryLabels = (categories?: ManagedAppCategory[] | null) =>
  (categories || []).map(managedAppCategoryLabel).filter(Boolean)

export const managedAppCategoryOptions = () =>
  Object.values(ManagedAppCategory).map((value) => ({ value, label: managedAppCategoryLabel(value) }))

export const suggestManagedAppNextVersion = (currentVersion?: string) => {
  if (!currentVersion) {
    return '1.0.0'
  }

  const versionParts = currentVersion.split('.')

  if (versionParts.length === 3) {
    // Increment minor version for new draft
    versionParts[1] = String(Number(versionParts[1]) + 1)
    versionParts[2] = '0'
    return versionParts.join('.')
  } else {
    return ''
  }
}

/**
 * `base.meta.appFirst` — the base was created through the App or Website build
 * flow, so a browser with no rail order of its own starts it with Apps first.
 * Written once at creation; users reorder the rail by dragging.
 */
export const BASE_META_APP_FIRST = 'appFirst'

export const isAppFirstBase = (base?: Pick<BaseType, 'meta'> | null) => !!parseProp(base?.meta)?.[BASE_META_APP_FIRST]

/**
 * The per-user order changes for dropping `base` between `before` and `after` in the base list:
 * their midpoint when both are ordered and distinct, otherwise the whole list numbered once in its
 * new arrangement, keeping only the bases whose order changes.
 */
export function computeBaseReorder(
  all: NcProject[],
  base: NcProject,
  { before, after }: { before?: NcProject; after?: NcProject },
): Array<{ base: NcProject; order: number }> {
  if (before?.order != null && after?.order != null && before.order < after.order) {
    return [{ base, order: (before.order + after.order) / 2 }]
  }
  if (!before && after?.order != null && after.order > 0) return [{ base, order: after.order / 2 }]
  if (before?.order != null && !after) return [{ base, order: before.order + 1 }]

  const sorted = [...all].sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || 0)
  const moving = sorted.find((b) => b.id === base.id) ?? base
  const rest = sorted.filter((b) => b.id !== base.id)
  const at = before
    ? rest.findIndex((b) => b.id === before.id) + 1
    : after
    ? rest.findIndex((b) => b.id === after.id)
    : rest.length
  rest.splice(Math.max(0, at), 0, moving)

  return rest.map((b, i) => ({ base: b, order: i + 1 })).filter((change) => change.order !== change.base.order)
}

// A shared-base link param is a bare uuid or a full URL (e.g. https://app.nocodb.com/base/<uuid>).
export const parseSharedBaseParam = (raw: string): { uuid: string; origin: string | null } => {
  try {
    const url = new URL(raw)
    const match = url.pathname.match(/\/base\/([^/?#]+)/)
    return { uuid: match?.[1] ?? raw, origin: url.origin }
  } catch {
    return { uuid: raw, origin: null }
  }
}
