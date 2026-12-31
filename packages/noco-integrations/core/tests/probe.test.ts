import { describe, expect, it } from 'vitest';
import {
  isExpression,
  probeErrorResult,
  probeUnresolved,
} from '../src/workflow-node/probe';

const outputs = { id: null, success: true };
const httpError = (status: number) =>
  Object.assign(new Error(`HTTP ${status}`), { status });

describe('probeErrorResult', () => {
  it.each([
    ['503', httpError(503)],
    ['429', httpError(429)],
    ['an axios 502', { message: 'bad gateway', response: { status: 502 } }],
    ['a network error', Object.assign(new Error('getaddrinfo'), { code: 'ENOTFOUND' })],
    ['a timeout', Object.assign(new Error('timed out'), { name: 'TimeoutError' })],
  ])('passes unchecked on %s, with the outputs and a log', (_, error) => {
    const result = probeErrorResult('Acme', error, { startTime: Date.now(), outputs });

    expect(result.status).toBe('success');
    expect(result.outputs).toEqual(outputs);
    expect(result.logs?.[0]).toMatchObject({
      level: 'warn',
      message: "Couldn't reach Acme; not checked",
    });
  });

  it.each([400, 401, 403, 404, 422])('fails on %i', (status) => {
    const result = probeErrorResult('Acme', httpError(status), {
      startTime: Date.now(),
      outputs,
    });

    expect(result.status).toBe('error');
    expect(result.error).toEqual({ message: `HTTP ${status}`, code: String(status) });
  });

  it('reads statusCode (Graph) and response.status (axios)', () => {
    const start = Date.now();
    expect(probeErrorResult('A', { statusCode: 404 }, { startTime: start }).status).toBe('error');
    expect(probeErrorResult('A', { response: { status: 401 } }, { startTime: start }).status).toBe('error');
  });

  it('lets the caller decide for providers that answer 200 with an error', () => {
    const start = Date.now();
    expect(probeErrorResult('A', new Error('x'), { startTime: start, configError: true }).status).toBe('error');
    expect(probeErrorResult('A', httpError(404), { startTime: start, configError: false }).status).toBe('success');
  });

  it('passes a 404 on an id that comes from an earlier step', () => {
    const result = probeErrorResult('A', httpError(404), {
      startTime: Date.now(),
      outputs,
      fromExpression: true,
    });

    expect(result.status).toBe('success');
    expect(result.logs?.[0].message).toContain('checked at run time');
    expect(
      probeErrorResult('A', httpError(401), { startTime: Date.now(), fromExpression: true }).status,
    ).toBe('error');
  });
});

describe('probeUnresolved and isExpression', () => {
  it('passes with a warning', () => {
    const result = probeUnresolved('Issue number', outputs, Date.now());
    expect(result.status).toBe('success');
    expect(result.logs?.[0]).toMatchObject({
      level: 'warn',
      message: 'Issue number comes from an earlier step and is resolved at run time',
    });
  });

  it('spots expressions only', () => {
    expect(isExpression("{{ $('Create issue').issue.number }}")).toBe(true);
    expect(isExpression('42')).toBe(false);
    expect(isExpression(42)).toBe(false);
  });
});
