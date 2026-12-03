import { resolveProgressColor } from './progressColor';

const meta = {
  progress_color: '#000001',
  progress_color_conditions: [
    {
      id: 'r1',
      color: '#000002',
      conditions: [{ id: 'c1', comparison_op: 'lt', value: 50 }],
    },
    {
      id: 'r2',
      color: '#000003',
      logical_op: 'or',
      conditions: [
        { id: 'c2', comparison_op: 'eq', value: 75 },
        { id: 'c3', comparison_op: 'gt', value: 110 },
      ],
    },
    {
      id: 'r3',
      color: '#000004',
      conditions: [
        { id: 'c4', comparison_op: 'gte', value: 40 },
        { id: 'c5', comparison_op: 'lte', value: 100 },
      ],
    },
  ],
};

describe('resolveProgressColor', () => {
  it.each([
    [10, '#000002'], // first rule wins over r3
    [49.5, '#000002'], // decimals compare exactly
    [-20, '#000002'], // raw value, not clamped to 0
    [75, '#000003'], // or: first condition
    [130, '#000003'], // or: second condition, above the 100 clamp
    [60, '#000004'], // and: both hold
    [101, '#000001'], // nothing matches → progress_color
  ])('%s → %s', (value, expected) => {
    expect(resolveProgressColor(meta, value)).toBe(expected);
  });

  it('skips incomplete conditions and rules', () => {
    const m = {
      progress_color_conditions: [
        {
          id: 'r',
          color: '#000005',
          conditions: [{ id: 'c', comparison_op: 'gt', value: null }],
        },
      ],
    };
    expect(resolveProgressColor(m, 90)).toBeNull();
  });

  it('returns progress_color for empty values and null without any setting', () => {
    expect(resolveProgressColor(meta, null)).toBe('#000001');
    expect(resolveProgressColor({}, 50)).toBeNull();
  });
});
