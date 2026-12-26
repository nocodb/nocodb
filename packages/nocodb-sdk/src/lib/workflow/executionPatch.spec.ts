import {
  applyWorkflowExecutionPatch,
  WorkflowExecutionPatcher,
} from './executionPatch';
import type { WorkflowExecutionPatch } from './executionPatch';
import type { WorkflowExecutionState } from './interface';

const step = (nodeId: string, output: unknown = { ok: true }) => ({
  nodeId,
  nodeTitle: nodeId,
  status: 'success' as const,
  output,
  startTime: 1,
  endTime: 2,
});

// The processor patches the saved JSON, never the live object.
const saved = (state: WorkflowExecutionState, seq: number) =>
  JSON.parse(JSON.stringify({ ...state, progressSeq: seq }));

const withoutLoopItems = (state: any) =>
  state.activeLoops
    ? {
        ...state,
        activeLoops: state.activeLoops.map(({ state: s, ...loop }: any) => {
          const { items: _items, ...rest } = s;
          return { ...loop, state: rest };
        }),
      }
    : state;

// Replays a patch stream onto `client`, checking each result against the saves.
const replay = (
  client: any,
  patches: WorkflowExecutionPatch[],
  saves: any[]
) => {
  patches.forEach((patch, i) => {
    const result = applyWorkflowExecutionPatch(client, patch);
    expect(result.status).toBe('applied');
    client = (result as { state: unknown }).state;
    expect(client).toStrictEqual(withoutLoopItems(saves[i]));
  });
  return client;
};

describe('WorkflowExecutionPatcher + applyWorkflowExecutionPatch', () => {
  it('rebuilds every saved state on the client, a loop run included', () => {
    const patcher = new WorkflowExecutionPatcher();
    const items = Array.from({ length: 50 }, (_, i) => ({ Id: i }));
    const state: WorkflowExecutionState = {
      id: 'run',
      workflowId: 'wf',
      status: 'running',
      startTime: 1,
      nodeResults: [],
      triggerData: { row: 1 },
    };
    const patches: WorkflowExecutionPatch[] = [];
    const snapshots: any[] = [];
    const save = () => {
      const snap = saved(state, snapshots.length + 1);
      snapshots.push(snap);
      patches.push(patcher.next(snap));
    };

    save();
    state.nodeResults.push(step('list'));
    state.currentNodeId = 'iterate';
    save();
    state.nodeResults.push(step('iterate'));
    state.activeLoops = [
      {
        nodeId: 'iterate',
        nodeTitle: 'Each',
        state: { items, currentIndex: 0, totalItems: 50 },
        bodyPort: 'body',
        exitPort: 'exit',
        bodyStartNodeId: 'find',
        exitNodeId: null,
      },
    ];
    state.loops = {
      iterate: {
        nodeId: 'iterate',
        nodeTitle: 'Each',
        totalIterations: 50,
        iterations: {},
      },
    };
    for (let i = 0; i < 3; i++) {
      state.activeLoops[0].state.currentIndex = i;
      state.loops.iterate.iterations[i] = {
        iterationIndex: i,
        nodeResults: [],
      };
      for (const id of ['find', 'if', 'update']) {
        state.loops.iterate.iterations[i].nodeResults.push(step(`${id}${i}`));
        state.currentNodeId = id;
        save();
      }
    }
    delete state.currentNodeId;
    state.activeLoops = [];
    save();

    // The third item's last step goes out alone, as an append in its iteration.
    expect(patches[patches.length - 2].ops).toEqual([
      { op: 'set', path: ['currentNodeId'], value: 'update' },
      {
        op: 'append',
        path: ['loops', 'iterate', 'iterations', '2', 'nodeResults'],
        items: [step('update2')],
      },
    ]);

    replay(undefined, patches, snapshots);
  });

  it('rebuilds nested loops, and a resume onto a client already holding the run', () => {
    let patcher = new WorkflowExecutionPatcher();
    const state: any = {
      id: 'run',
      workflowId: 'wf',
      status: 'running',
      startTime: 1,
      nodeResults: [step('outer')],
      loops: {
        outer: {
          nodeId: 'outer',
          nodeTitle: 'O',
          totalIterations: 2,
          iterations: {},
        },
      },
    };
    const saves: any[] = [];
    const patches: WorkflowExecutionPatch[] = [];
    let seq = 0;
    let client: any = undefined;
    const save = () => {
      const snap = saved(state, ++seq);
      saves.push(snap);
      patches.push(patcher.next(snap));
    };
    save();
    for (let o = 0; o < 2; o++) {
      state.loops.outer.iterations[o] = {
        iterationIndex: o,
        nodeResults: [step(`inner-loop${o}`)],
        childLoops: {
          inner: {
            nodeId: 'inner',
            nodeTitle: 'I',
            totalIterations: 2,
            iterations: {},
          },
        },
      };
      save();
      for (let i = 0; i < 2; i++) {
        const inner = state.loops.outer.iterations[o].childLoops.inner;
        inner.iterations[i] = { iterationIndex: i, nodeResults: [] };
        inner.iterations[i].nodeResults.push(step(`s${o}.${i}`));
        save();
        if (o === 1 && i === 0) {
          // A resume: the worker restarts with a fresh patcher mid-run.
          client = replay(undefined, patches, saves);
          patcher = new WorkflowExecutionPatcher();
          state.nodeResults.push(step('resumed'));
          patches.length = 0;
          saves.length = 0;
          save();
          expect(patches[0].baseSeq).toBeNull();
          client = replay(client, patches, saves);
          patches.length = 0;
          saves.length = 0;
        }
      }
    }
    state.status = 'completed';
    save();
    replay(client, patches, saves);
  });

  it('does not walk iterations that have finished', () => {
    const patcher = new WorkflowExecutionPatcher();
    const iterations: Record<number, any> = {};
    const state: any = {
      id: 'run',
      workflowId: 'wf',
      status: 'running',
      startTime: 1,
      nodeResults: [],
      loops: {
        l: { nodeId: 'l', nodeTitle: 'L', totalIterations: 500, iterations },
      },
    };
    for (let i = 0; i < 500; i++) {
      iterations[i] = { iterationIndex: i, nodeResults: [step(`s${i}`)] };
    }
    patcher.next(saved(state, 1));

    const next = saved(state, 2);
    let reads = 0;
    const its = next.loops.l.iterations;
    for (let i = 0; i < 499; i++) {
      its[i] = new Proxy(its[i], {
        get: (t, k) => (reads++, Reflect.get(t, k)),
        ownKeys: (t) => (reads++, Reflect.ownKeys(t)),
      });
    }
    its[499].nodeResults.push(step('s499b'));
    its[500] = { iterationIndex: 500, nodeResults: [step('s500')] };
    const patch = patcher.next(next);

    expect(reads).toBe(0);
    expect(patch.ops).toStrictEqual([
      {
        op: 'append',
        path: ['loops', 'l', 'iterations', '499', 'nodeResults'],
        items: [step('s499b')],
      },
      {
        op: 'set',
        path: ['loops', 'l', 'iterations', '500'],
        value: { iterationIndex: 500, nodeResults: [step('s500')] },
      },
    ]);
  });

  it('drops a removed key named like an Object prototype member', () => {
    const patcher = new WorkflowExecutionPatcher();
    const state: any = {
      id: 'run',
      workflowId: 'wf',
      status: 'running',
      startTime: 1,
      nodeResults: [],
      loops: { constructor: { nodeId: 'constructor', iterations: {} } },
    };
    patcher.next(saved(state, 1));
    state.loops = {};
    expect(patcher.next(saved(state, 2)).ops).toStrictEqual([
      { op: 'unset', path: ['loops', 'constructor'] },
    ]);
  });

  it('sends a step as an append, not the history before it', () => {
    const patcher = new WorkflowExecutionPatcher();
    const big = 'x'.repeat(10_000);
    const state: WorkflowExecutionState = {
      id: 'run',
      workflowId: 'wf',
      status: 'running',
      startTime: 1,
      nodeResults: Array.from({ length: 20 }, (_, i) => step(`s${i}`, big)),
    };
    patcher.next(saved(state, 1));
    state.nodeResults.push(step('s20', 'small'));
    const patch = patcher.next(saved(state, 2));

    expect(patch).toEqual({
      seq: 2,
      baseSeq: 1,
      ops: [
        { op: 'append', path: ['nodeResults'], items: [step('s20', 'small')] },
      ],
    });
  });

  it('never sends the loop item list', () => {
    const patcher = new WorkflowExecutionPatcher();
    const state = {
      id: 'run',
      workflowId: 'wf',
      status: 'running',
      startTime: 1,
      nodeResults: [],
      activeLoops: [
        { nodeId: 'l', state: { items: [1, 2, 3], currentIndex: 0 } },
      ],
    } as unknown as WorkflowExecutionState;
    const first = patcher.next(saved(state, 1));
    (state.activeLoops![0].state as any).currentIndex = 1;
    const second = patcher.next(saved(state, 2));

    expect(JSON.stringify([first, second])).not.toContain('items');
    expect(second.ops).toEqual([
      {
        op: 'set',
        path: ['activeLoops'],
        value: [{ nodeId: 'l', state: { currentIndex: 1 } }],
      },
    ]);
  });

  it('drops a field the state no longer has', () => {
    const patcher = new WorkflowExecutionPatcher();
    const state: WorkflowExecutionState = {
      id: 'run',
      workflowId: 'wf',
      status: 'running',
      startTime: 1,
      nodeResults: [],
      pendingRetry: { key: 'k', attempts: [] },
    };
    let client = (
      applyWorkflowExecutionPatch(
        undefined,
        patcher.next(saved(state, 1))
      ) as any
    ).state;
    delete state.pendingRetry;
    const patch = patcher.next(saved(state, 2));

    expect(patch.ops).toEqual([{ op: 'unset', path: ['pendingRetry'] }]);
    client = (applyWorkflowExecutionPatch(client, patch) as any).state;
    expect(client).not.toHaveProperty('pendingRetry');
  });

  it('ignores an old patch and asks for a reload after a missed one', () => {
    const at = (progressSeq?: number) => ({ nodeResults: [], progressSeq });
    const patch = (seq: number, baseSeq: number | null) => ({
      seq,
      baseSeq,
      ops: [],
    });

    expect(applyWorkflowExecutionPatch(at(5), patch(5, 4)).status).toBe(
      'stale'
    );
    expect(applyWorkflowExecutionPatch(at(5), patch(7, 6)).status).toBe('gap');
    // Loaded before progress counted: only a full state can follow.
    expect(applyWorkflowExecutionPatch(at(), patch(3, 2)).status).toBe('gap');
    expect(applyWorkflowExecutionPatch(at(), patch(3, null)).status).toBe(
      'applied'
    );
    expect(applyWorkflowExecutionPatch(at(5), patch(6, 5)).status).toBe(
      'applied'
    );
  });

  it('leaves the state it was given untouched', () => {
    const state = { nodeResults: [step('a')], progressSeq: 1 };
    const copy = JSON.parse(JSON.stringify(state));
    applyWorkflowExecutionPatch(state, {
      seq: 2,
      baseSeq: 1,
      ops: [{ op: 'append', path: ['nodeResults'], items: [step('b')] }],
    });

    expect(state).toEqual(copy);
  });
});
