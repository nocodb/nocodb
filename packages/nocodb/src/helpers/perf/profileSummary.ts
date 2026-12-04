import { readFile } from 'node:fs/promises';

interface CallFrame {
  functionName: string;
  url: string;
  lineNumber: number;
}

interface CpuNode {
  id: number;
  callFrame: CallFrame;
  hitCount: number;
  children?: number[];
}

interface HeapNode {
  id: number;
  callFrame: CallFrame;
  selfSize: number;
  children: HeapNode[];
}

const IGNORED = new Set(['(idle)', '(program)', '(root)']);

// "fn knex/lib/util/string.js:30" — drops the pnpm store / absolute prefix.
function frameLabel(cf: CallFrame) {
  const url = cf.url
    .replace(/^.*node_modules\/(\.pnpm\/[^/]+\/node_modules\/)?/, '')
    .replace(/^.*\/packages\/nocodb\//, '')
    .replace(/^(file|webpack):\/\/\/?/, '');
  const fn = cf.functionName || '(anonymous)';
  return url ? `${fn} ${url}:${cf.lineNumber + 1}` : fn;
}

const pct = (part: number, total: number) =>
  `${((part / (total || 1)) * 100).toFixed(1).padStart(5)}%`;

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)}MB`;

function topRows(self: Map<string, number>, total: number, top: number) {
  return [...self]
    .sort((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([label, n]) => `    ${pct(n, total)}  ${label}`);
}

function summarizeCpu(
  profile: { nodes: CpuNode[]; startTime: number; endTime: number },
  top: number,
) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map<number, number>();
  for (const n of profile.nodes)
    for (const c of n.children ?? []) parent.set(c, n.id);

  const self = new Map<string, number>();
  let total = 0;
  for (const n of profile.nodes) {
    if (IGNORED.has(n.callFrame.functionName)) continue;
    total += n.hitCount;
    const label = frameLabel(n.callFrame);
    self.set(label, (self.get(label) ?? 0) + n.hitCount);
  }

  const hottest = profile.nodes
    .filter((n) => !n.callFrame.functionName.startsWith('('))
    .sort((a, b) => b.hitCount - a.hitCount)[0];
  const stack: string[] = [];
  for (
    let id = hottest?.id;
    id !== undefined && stack.length < 12;
    id = parent.get(id)
  ) {
    const cf = byId.get(id).callFrame;
    if (!cf.functionName.startsWith('(')) stack.push(`      ${frameLabel(cf)}`);
  }

  const ms = Math.round((profile.endTime - profile.startTime) / 1000);
  return [
    `  ${ms}ms profiled, ${total} busy samples. Self time:`,
    ...topRows(self, total, top),
    '  Hottest stack:',
    ...stack,
  ].join('\n');
}

function summarizeHeap(profile: { head: HeapNode }, top: number) {
  const self = new Map<string, number>();
  let total = 0;
  const walk = (n: HeapNode) => {
    if (n.selfSize) {
      total += n.selfSize;
      const label = frameLabel(n.callFrame);
      self.set(label, (self.get(label) ?? 0) + n.selfSize);
    }
    n.children.forEach(walk);
  };
  walk(profile.head);
  return [
    `  ${mb(total)} sampled live allocations. By allocation site:`,
    ...topRows(self, total, top),
  ].join('\n');
}

export async function summarizeProfile(file: string, top = 6): Promise<string> {
  try {
    const profile = JSON.parse(await readFile(file, 'utf8'));
    return profile.head
      ? summarizeHeap(profile, top)
      : summarizeCpu(profile, top);
  } catch (e) {
    return `  (summary unavailable: ${e.message})`;
  }
}
