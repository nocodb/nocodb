import { describe, expect, it } from 'vitest';
import { anthropicCompatMiddleware, systemAfterAssistantAsUser } from '../src/ai/anthropicCompat';
import type { LanguageModelV4Prompt } from '@ai-sdk/provider';

const sys = (text: string) => ({ role: 'system' as const, content: text });
const user = (text: string) => ({ role: 'user' as const, content: [{ type: 'text' as const, text }] });
const asst = (text: string) => ({ role: 'assistant' as const, content: [{ type: 'text' as const, text }] });
const roles = (p: LanguageModelV4Prompt) => p.map((m) => m.role[0]).join('');

describe('systemAfterAssistantAsUser', () => {
  it('leaves system messages after a user turn alone', () => {
    const p = [sys('prompt'), user('hi'), sys('ctx')];
    expect(systemAfterAssistantAsUser(p)).toEqual(p);
  });

  it('sends system messages after an assistant turn as user turns, so the prompt ends on a user turn', () => {
    const out = systemAfterAssistantAsUser([sys('prompt'), user('hi'), asst('calling'), sys('a'), sys('b')]);
    expect(roles(out)).toBe('suauu');
    expect(out[3]).toEqual(user('a'));
  });
});

describe('anthropicCompatMiddleware tool choice', () => {
  const tools = [
    { type: 'function' as const, name: 'a', inputSchema: {} },
    { type: 'function' as const, name: 'b', inputSchema: {} },
  ];
  const run = (modelId: string, toolChoice: any) =>
    anthropicCompatMiddleware.transformParams!({
      type: 'generate',
      params: { prompt: [user('hi')], tools, toolChoice } as any,
      model: { modelId } as any,
    });

  it('downgrades a forced choice to auto for models that refuse it', async () => {
    expect((await run('claude-sonnet-5-6', { type: 'required' })).toolChoice).toEqual({ type: 'auto' });
    const one = await run('claude-opus-5-6', { type: 'tool', toolName: 'b' });
    expect(one.toolChoice).toEqual({ type: 'auto' });
    expect(one.tools?.map((t: any) => t.name)).toEqual(['b']);
  });

  it('leaves other models alone', async () => {
    expect((await run('claude-haiku-5-5', { type: 'required' })).toolChoice).toEqual({ type: 'required' });
  });
});
