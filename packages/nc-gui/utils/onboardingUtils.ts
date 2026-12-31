import type { TemplateCardType } from 'nocodb-sdk'
import type { Accessory } from '~/lib/leopard/wardrobe'
import type { Outfit } from '~/lib/leopard/rig'

/**
 * What the three-step onboarding offers. Keys go into telemetry, so don't rename them;
 * the words shown for each live under `labels.firstRun` in en.json.
 */
export interface OnboardingAi {
  key: 'claude' | 'chatgpt' | 'gemini' | 'copilot' | 'cursor' | 'mistral' | 'none'
  /** Brand name, never translated. "None yet" has none. */
  name?: string
  icon?: IconMapKey
  /** The guide `?mcp=` opens for it. */
  guide?: string
}

export interface OnboardingRole {
  key: 'sales' | 'marketing' | 'ops' | 'eng' | 'exec' | 'support' | 'finance' | 'people' | 'other'
  outfit: Outfit
  wear: Accessory[]
  starters: OnboardingStarterKey[]
}

export interface OnboardingStarter {
  /** Title in the nocodb.com catalog. Without one NocoAI builds it, so it is offered only where NocoAI is. */
  template?: string
  icon: IconMapKey
  colour: string
  /** Words in a typed goal that mean this starter. */
  words: RegExp
}

export type OnboardingAiKey = OnboardingAi['key']

export type OnboardingRoleKey = OnboardingRole['key']

export const onboardingAis: OnboardingAi[] = [
  { key: 'claude', name: 'Claude', icon: 'ncLogoClaudeColored', guide: 'claude' },
  { key: 'chatgpt', name: 'ChatGPT', icon: 'ncLogoOpenAi', guide: 'chatgpt' },
  { key: 'gemini', name: 'Gemini', icon: 'ncLogoGeminiAiColored', guide: 'others' },
  { key: 'copilot', name: 'Copilot', icon: 'ncGithub', guide: 'copilot' },
  { key: 'cursor', name: 'Cursor', icon: 'ncLogoCursor', guide: 'cursor' },
  { key: 'mistral', name: 'Mistral', icon: 'mistral', guide: 'others' },
  { key: 'none' },
]

export const onboardingStarters = {
  crm: { icon: 'ncUsers', colour: '#FF6B4A', words: /\b(crm|deals?|leads?|pipeline|prospects?)\b/gi },
  orders: {
    template: 'Order Tracking & Invoicing',
    icon: 'ncPackage',
    colour: '#2D7FF9',
    words: /\b(orders?|invoic\w*|deliver\w*|fulfil\w*)\b/gi,
  },
  competitors: {
    template: 'Competitive Analysis',
    icon: 'ncBarChart2',
    colour: '#7A5CFF',
    words: /\b(competit\w*|rivals?)\b/gi,
  },
  content: {
    template: 'Content Tracking & Operations',
    icon: 'ncCalendar',
    colour: '#D9488B',
    words: /\b(content|editorial|blogs?|articles?|social|campaigns?)\b/gi,
  },
  events: {
    template: 'Event Planning & Budgeting',
    icon: 'ncFlag',
    colour: '#7A5CFF',
    words: /\b(events?|conference|venues?|speakers?|wedding)\b/gi,
  },
  inventory: {
    template: 'Inventory Tracking',
    icon: 'ncBox',
    colour: '#C26A10',
    words: /\b(inventor\w*|stock|warehouses?|reorder\w*)\b/gi,
  },
  assets: {
    template: 'Asset Tracker',
    icon: 'ncServer',
    colour: '#12876F',
    words: /\b(assets?|equipment|laptops?|devices?)\b/gi,
  },
  bugs: { icon: 'ncAlertTriangle', colour: '#E0253A', words: /\b(bugs?|defects?|incidents?)\b/gi },
  roadmap: {
    template: 'Product Roadmap',
    icon: 'ncMapPin',
    colour: '#2D7FF9',
    words: /\b(roadmap|releases?|features?|sprints?)\b/gi,
  },
  feedback: {
    template: 'Product Feedback Analysis',
    icon: 'ncMessageCircle',
    colour: '#12876F',
    words: /\b(feedback|reviews?|surveys?)\b/gi,
  },
  projects: {
    template: 'Project Tracker',
    icon: 'ncCheckSquare',
    colour: '#2440EB',
    words: /\b(projects?|tasks?|deadlines?|milestones?)\b/gi,
  },
  goals: {
    template: 'Objectives and Key Results (OKR)',
    icon: 'ncTarget',
    colour: '#7A5CFF',
    words: /\b(okrs?|goals?|objectives?|kpis?)\b/gi,
  },
  resources: {
    template: 'Resource Planning',
    icon: 'ncClock',
    colour: '#C26A10',
    words: /\b(resourc\w*|capacity|allocat\w*|headcount)\b/gi,
  },
  tickets: { icon: 'ncHelp', colour: '#12876F', words: /\b(tickets?|help ?desk|support requests?)\b/gi },
  expenses: {
    template: 'Expense Tracking',
    icon: 'ncCreditCard',
    colour: '#12876F',
    words: /\b(expens\w*|receipts?|spend\w*|reimburse\w*)\b/gi,
  },
  compliance: {
    template: 'Compliance Tracking',
    icon: 'ncShield',
    colour: '#2D7FF9',
    words: /\b(complian\w*|audits?|regulat\w*)\b/gi,
  },
  hiring: {
    template: 'Simple Applicant Tracker',
    icon: 'ncUserPlus',
    colour: '#D9488B',
    words: /\b(hir(e|es|ing)|candidates?|applicants?|recruit\w*|interviews?)\b/gi,
  },
  newhires: {
    template: 'Employee Onboarding',
    icon: 'ncSmile',
    colour: '#C26A10',
    words: /\b(new (hires?|starters?|joiners?)|onboard\w*)\b/gi,
  },
  directory: {
    template: 'Employee Directory',
    icon: 'ncUsers',
    colour: '#2D7FF9',
    words: /\b(directory|org chart|employees?|staff)\b/gi,
  },
} satisfies Record<string, OnboardingStarter>

export type OnboardingStarterKey = keyof typeof onboardingStarters

export const onboardingRoles: OnboardingRole[] = [
  { key: 'sales', outfit: 'tee', wear: ['bow-tie'], starters: ['crm', 'orders', 'competitors', 'events'] },
  { key: 'marketing', outfit: 'red-tee', wear: ['flower'], starters: ['content', 'events', 'competitors'] },
  { key: 'ops', outfit: 'jumper', wear: ['beanie'], starters: ['inventory', 'orders', 'assets'] },
  {
    key: 'eng',
    outfit: 'hoodie',
    wear: ['headphones'],
    starters: ['bugs', 'roadmap', 'projects', 'feedback'],
  },
  { key: 'exec', outfit: 'vest', wear: ['glasses', 'bow-tie'], starters: ['goals', 'projects', 'resources'] },
  {
    key: 'support',
    outfit: 'tee',
    wear: ['headphones'],
    starters: ['tickets', 'feedback', 'projects', 'orders'],
  },
  { key: 'finance', outfit: 'vest', wear: ['glasses'], starters: ['expenses', 'orders', 'compliance'] },
  { key: 'people', outfit: 'jumper', wear: ['scarf'], starters: ['hiring', 'newhires', 'directory'] },
  { key: 'other', outfit: 'tee', wear: [], starters: ['projects', 'expenses', 'events'] },
]

/** Words that say nothing about what a template holds. */
const GENERIC_WORDS = new Set(
  'and the for with our all from into that this track tracks tracking tracker manage managing management system simple plan planning keep build make create list data'.split(
    ' ',
  ),
)

function titleWords(text: string) {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2 && !GENERIC_WORDS.has(word))
}

/** "matter" and "matters" are one word; "app" and "applicant" are not. */
function isSameWord(a: string, b: string) {
  const [short, long] = a.length < b.length ? [a, b] : [b, a]

  return short === long || (short.length > 3 && long.startsWith(short))
}

function starterCard(key: OnboardingStarterKey, cards: TemplateCardType[]) {
  const starter: OnboardingStarter = onboardingStarters[key]

  return starter.template ? cards.find((card) => card.title === starter.template) : undefined
}

/** The three starters to offer a role: the ones a template or, where there is none for it, NocoAI can make. */
export function onboardingSuggestions(
  role: OnboardingRoleKey,
  cards: TemplateCardType[],
  hasAi: boolean,
): OnboardingStarterKey[] {
  const starters = onboardingRoles.find((r) => r.key === role)?.starters ?? []

  return starters
    .filter((key) => {
      const starter: OnboardingStarter = onboardingStarters[key]

      return starter.template ? !!starterCard(key, cards) : hasAi
    })
    .slice(0, 3)
}

/**
 * The template to open for a goal, or undefined when none is a close fit: an unrelated
 * project is a worse first screen than an empty one.
 */
export function matchOnboardingTemplate(
  goal: string,
  cards: TemplateCardType[],
  starter?: OnboardingStarterKey,
): TemplateCardType | undefined {
  if (starter) return starterCard(starter, cards)

  const [best] = (Object.keys(onboardingStarters) as OnboardingStarterKey[])
    .map((key) => ({ key, hits: goal.match(onboardingStarters[key].words)?.length ?? 0 }))
    .filter(({ hits }) => hits > 0)
    .sort((a, b) => b.hits - a.hits)

  if (best) return starterCard(best.key, cards)

  // Not one of ours: a template whose own title is most of what they said, e.g. "legal matters".
  const goalWords = titleWords(goal)
  const [closest] = cards
    .map((card) => {
      const words = titleWords(card.title)
      const hits = words.filter((word) => goalWords.some((g) => isSameWord(g, word))).length
      return { card, fit: words.length ? hits / words.length : 0 }
    })
    .sort((a, b) => b.fit - a.fit)

  return closest && closest.fit >= 0.5 ? closest.card : undefined
}
