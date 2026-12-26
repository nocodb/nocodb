import type { WorkflowExecutionState } from './interface';

/** Object keys from the state's root; never an array index. */
export type ExecutionPatchPath = string[];

export type ExecutionPatchOp =
  | { op: 'set'; path: ExecutionPatchPath; value: unknown }
  | { op: 'unset'; path: ExecutionPatchPath }
  | { op: 'append'; path: ExecutionPatchPath; items: unknown[] };

/**
 * A running run's progress since the last one sent. `seq` is the
 * `progressSeq` of the state it leads to. With `baseSeq` null its single op
 * replaces the whole state; otherwise it applies only to a state at `baseSeq`.
 */
export interface WorkflowExecutionPatch {
  seq: number;
  baseSeq: number | null;
  ops: ExecutionPatchOp[];
}

/**
 * Step results are never edited once recorded, so a `nodeResults` list is
 * tracked by length and sent as appends. Inside `loops` the tree is diffed
 * key by key; every other root key is sent whole when it changes.
 */
type Shadow =
  | { kind: 'json'; json: string }
  | { kind: 'list'; length: number }
  | { kind: 'tree'; children: Record<string, Shadow> };

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const hasOwn = (o: object, k: string) =>
  Object.prototype.hasOwnProperty.call(o, k);

function kindOf(key: string, value: unknown, inLoops: boolean): Shadow['kind'] {
  if (key === 'nodeResults' && Array.isArray(value)) return 'list';
  if (inLoops && isPlainObject(value)) return 'tree';
  return 'json';
}

function shadowOf(key: string, value: unknown, inLoops: boolean): Shadow {
  const kind = kindOf(key, value, inLoops);
  if (kind === 'list') return { kind, length: (value as unknown[]).length };
  if (kind === 'json') return { kind, json: JSON.stringify(value) };
  const children: Record<string, Shadow> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) children[k] = shadowOf(k, v, true);
  }
  return { kind, children };
}

function diffChild(
  path: ExecutionPatchPath,
  key: string,
  value: unknown,
  prev: Shadow | undefined,
  inLoops: boolean,
  ops: ExecutionPatchOp[]
): Shadow {
  const kind = kindOf(key, value, inLoops);
  if (!prev || prev.kind !== kind) {
    ops.push({ op: 'set', path, value });
    return shadowOf(key, value, inLoops);
  }
  if (prev.kind === 'list') {
    const list = value as unknown[];
    if (list.length < prev.length) ops.push({ op: 'set', path, value });
    else if (list.length > prev.length) {
      ops.push({ op: 'append', path, items: list.slice(prev.length) });
    }
    return { kind: 'list', length: list.length };
  }
  if (prev.kind === 'tree') {
    return diffTree(
      path,
      value as Record<string, unknown>,
      prev,
      true,
      ops,
      key === 'iterations'
    );
  }
  const json = JSON.stringify(value);
  if (prev.json !== json) ops.push({ op: 'set', path, value });
  return { kind: 'json', json };
}

function diffTree(
  path: ExecutionPatchPath,
  value: Record<string, unknown>,
  prev: Extract<Shadow, { kind: 'tree' }>,
  inLoops: boolean,
  ops: ExecutionPatchOp[],
  iterations = false
): Shadow {
  // The engine only writes the current iteration, and indexes only grow: one
  // below the highest already sent is finished, so its shadow stands as is.
  let sealedBelow = -1;
  if (iterations) {
    for (const k of Object.keys(prev.children)) {
      sealedBelow = Math.max(sealedBelow, Number(k));
    }
  }
  const children: Record<string, Shadow> = {};
  for (const k of Object.keys(value)) {
    const v = value[k];
    if (v === undefined) continue;
    const before = hasOwn(prev.children, k) ? prev.children[k] : undefined;
    if (before && Number(k) < sealedBelow) {
      children[k] = before;
      continue;
    }
    children[k] = diffChild(
      [...path, k],
      k,
      v,
      before,
      inLoops || k === 'loops',
      ops
    );
  }
  for (const k of Object.keys(prev.children)) {
    if (!hasOwn(children, k)) ops.push({ op: 'unset', path: [...path, k] });
  }
  return { kind: 'tree', children };
}

// The loop's item list only serves a resume; the UI reads the position and
// count. `progressSeq` travels as the patch's `seq`.
function broadcastView(state: WorkflowExecutionState): Record<string, unknown> {
  const { progressSeq: _seq, ...view } = state;
  if (!view.activeLoops?.length) return view;
  return {
    ...view,
    activeLoops: view.activeLoops.map((loop) => {
      if (!isPlainObject(loop.state) || !('items' in loop.state)) return loop;
      const { items: _items, ...rest } = loop.state;
      return { ...loop, state: rest };
    }),
  };
}

/**
 * Turns a run's successive saved states into patches. Holds the shape of the
 * last state sent (lengths and small fields), not its step results.
 */
export class WorkflowExecutionPatcher {
  private shadow: Extract<Shadow, { kind: 'tree' }> | null = null;
  private seq: number | null = null;

  /** `state` is a saved snapshot, so it carries its `progressSeq`. */
  next(state: WorkflowExecutionState): WorkflowExecutionPatch {
    const view = broadcastView(state);
    const seq = state.progressSeq ?? 0;
    const ops: ExecutionPatchOp[] = [];
    const empty = { kind: 'tree' as const, children: {} };
    const shadow = diffTree([], view, this.shadow ?? empty, false, ops);
    const patch: WorkflowExecutionPatch = this.shadow
      ? { seq, baseSeq: this.seq, ops }
      : { seq, baseSeq: null, ops: [{ op: 'set', path: [], value: view }] };
    this.shadow = shadow as Extract<Shadow, { kind: 'tree' }>;
    this.seq = seq;
    return patch;
  }
}

function updateIn(
  node: unknown,
  path: ExecutionPatchPath,
  update: (current: unknown) => unknown
): unknown {
  if (!path.length) return update(node);
  const [key, ...rest] = path;
  const obj = isPlainObject(node) ? node : {};
  return { ...obj, [key]: updateIn(obj[key], rest, update) };
}

export type ExecutionPatchResult<T> =
  | { status: 'applied'; state: T }
  // Already at or past this patch.
  | { status: 'stale' }
  // Missed one: reload the run.
  | { status: 'gap' };

/**
 * Applies a patch without touching `state`: containers along each op's path
 * are copied, the rest is shared.
 */
export function applyWorkflowExecutionPatch<
  T extends Partial<WorkflowExecutionState>
>(
  state: T | null | undefined,
  patch: WorkflowExecutionPatch
): ExecutionPatchResult<T> {
  const current = state?.progressSeq;
  if (typeof current === 'number' && patch.seq <= current) {
    return { status: 'stale' };
  }
  if (patch.baseSeq !== null && patch.baseSeq !== current) {
    return { status: 'gap' };
  }

  let next: unknown = state ?? {};
  for (const op of patch.ops) {
    if (op.op === 'unset') next = dropIn(next, op.path);
    else if (op.op === 'set') next = updateIn(next, op.path, () => op.value);
    else {
      next = updateIn(next, op.path, (cur) => [
        ...(Array.isArray(cur) ? cur : []),
        ...op.items,
      ]);
    }
  }
  return {
    status: 'applied',
    state: { ...(next as T), progressSeq: patch.seq },
  };
}

function dropIn(node: unknown, path: ExecutionPatchPath): unknown {
  if (!path.length || !isPlainObject(node)) return node;
  const [key, ...rest] = path;
  if (!rest.length) {
    const { [key]: _dropped, ...kept } = node;
    return kept;
  }
  return { ...node, [key]: dropIn(node[key], rest) };
}
