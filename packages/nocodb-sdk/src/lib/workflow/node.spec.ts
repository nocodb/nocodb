import { resolveWorkflowNodePorts } from './node';
import type { WorkflowNodeDefinition } from './node';

const router: Pick<WorkflowNodeDefinition, 'ports' | 'dynamicPorts'> = {
  ports: [
    { id: 'input', direction: 'input' },
    { id: 'fallback', direction: 'output', label: 'Otherwise' },
  ],
  dynamicPorts: {
    configKey: 'branches',
    defaultItems: [{ id: 'branch_1' }, { id: 'branch_2' }],
  },
};

const outputs = (config?: Record<string, any>) =>
  resolveWorkflowNodePorts(router, config)
    .filter((p) => p.direction === 'output')
    .map((p) => `${p.id}:${p.label}:${p.order}`);

describe('resolveWorkflowNodePorts', () => {
  it('returns the static ports of a node without dynamic ports', () => {
    const ports = [
      { id: 'true', direction: 'output' as const },
      { id: 'false', direction: 'output' as const },
    ];
    expect(resolveWorkflowNodePorts({ ports }, { branches: [] })).toBe(ports);
  });

  it('puts one port per branch, in order, before the fallback', () => {
    expect(
      outputs({
        branches: [
          { id: 'b_new', title: 'New' },
          { id: 'b_done', title: ' Done ' },
          { id: 'b_untitled' },
        ],
      })
    ).toEqual([
      'b_new:New:0',
      'b_done:Done:1',
      'b_untitled:Branch 3:2',
      'fallback:Otherwise:3',
    ]);
  });

  it('uses the default branches until the config has its own', () => {
    expect(outputs()).toEqual([
      'branch_1:Branch 1:0',
      'branch_2:Branch 2:1',
      'fallback:Otherwise:2',
    ]);
    expect(outputs({ branches: [] })).toEqual(['fallback:Otherwise:0']);
  });

  it('skips branches without an id and repeated ids', () => {
    expect(
      outputs({
        branches: [{ id: 'a' }, { title: 'no id' }, { id: 'A' }, { id: 'b' }],
      })
    ).toEqual(['a:Branch 1:0', 'b:Branch 4:1', 'fallback:Otherwise:2']);
  });

  it('keeps input ports', () => {
    expect(
      resolveWorkflowNodePorts(router, { branches: [] }).filter(
        (p) => p.direction === 'input'
      )
    ).toEqual([{ id: 'input', direction: 'input' }]);
  });
});
