import dagre from '@dagrejs/dagre'
import type { OnboardingWorkflow } from '~/composables/useOnboardingProject'

/** The workflow editor's card width, with the height of a two-line card. */
export const WORKFLOW_CARD = { width: 308, height: 64 }

export interface OnboardingWorkflowCard {
  step: OnboardingWorkflow['steps'][number]
  /** Top left corner. */
  x: number
  y: number
}

export interface OnboardingWorkflowLine {
  /** Index of the card it leads to: it is drawn along with it. */
  to: number
  path: string
  label?: string
  labelX: number
  labelY: number
}

/** Down, across and down again, with rounded corners. */
function toPath(x1: number, y1: number, x2: number, y2: number) {
  const middle = (y1 + y2) / 2
  const radius = Math.min(8, Math.abs(x2 - x1) / 2)
  const side = Math.sign(x2 - x1)

  if (radius < 1) return `M${x1} ${y1}V${y2}`

  return [
    `M${x1} ${y1}V${middle - radius}`,
    `Q${x1} ${middle} ${x1 + side * radius} ${middle}`,
    `H${x2 - side * radius}`,
    `Q${x2} ${middle} ${x2} ${middle + radius}`,
    `V${y2}`,
  ].join('')
}

/** Places the steps as the workflow editor does: top to bottom, with branches side by side. */
export function layoutOnboardingWorkflow({ steps, links: allLinks }: OnboardingWorkflow) {
  const { width, height } = WORKFLOW_CARD
  const indexes = new Map(steps.map(({ id }, i) => [id, i]))

  // Going back up is a loop, which isn't drawn.
  const links = allLinks.flatMap(({ from, to, label }) => {
    const [a, b] = [indexes.get(from), indexes.get(to)]

    return a !== undefined && b !== undefined && b > a ? [{ from: a, to: b, label }] : []
  })

  const graph = new dagre.graphlib.Graph()
  graph.setGraph({ rankdir: 'TB', nodesep: 48, ranksep: 56 })
  graph.setDefaultEdgeLabel(() => ({}))
  steps.forEach((_, i) => graph.setNode(String(i), { width, height }))
  links.forEach(({ from, to }) => graph.setEdge(String(from), String(to)))
  dagre.layout(graph)

  const cards: OnboardingWorkflowCard[] = steps.map((step, i) => {
    const { x, y } = graph.node(String(i))

    return { step, x: x - width / 2, y: y - height / 2 }
  })

  const lines: OnboardingWorkflowLine[] = links.map(({ from, to, label }) => {
    const x1 = cards[from]!.x + width / 2
    const y1 = cards[from]!.y + height
    const x2 = cards[to]!.x + width / 2
    const y2 = cards[to]!.y

    return { to, label, path: toPath(x1, y1, x2, y2), labelX: x2, labelY: y2 - (y2 - y1) / 4 }
  })

  return {
    cards,
    lines,
    width: Math.max(width, ...cards.map(({ x }) => x + width)),
    height: Math.max(height, ...cards.map(({ y }) => y + height)),
  }
}
