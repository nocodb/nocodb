import type {
  LanguageModelV4Middleware,
  LanguageModelV4Prompt,
} from '@ai-sdk/provider';

/**
 * Anthropic takes a system message mid-conversation only after a user turn,
 * and a conversation must end on one. Round context that follows an assistant
 * turn (an approval resume) goes as a user turn instead.
 */
export function systemAfterAssistantAsUser(
  prompt: LanguageModelV4Prompt,
): LanguageModelV4Prompt {
  let afterAssistant = false;
  return prompt.map((message) => {
    if (message.role === 'assistant') afterAssistant = true;
    else if (message.role !== 'system') afterAssistant = false;
    if (message.role !== 'system' || !afterAssistant) return message;
    return {
      role: 'user',
      content: [{ type: 'text', text: message.content }],
    };
  });
}

/** Models that refuse a forced tool choice; newer @ai-sdk/anthropic knows them itself. */
const REJECTS_FORCED_TOOL_USE = /claude-(sonnet-5-6|opus-5-6|fable-5)/;

export const anthropicCompatMiddleware: LanguageModelV4Middleware = {
  specificationVersion: 'v4',
  transformParams: async ({ params, model }) => {
    const forced =
      params.toolChoice?.type === 'required' ||
      params.toolChoice?.type === 'tool';
    if (!forced || !REJECTS_FORCED_TOOL_USE.test(model.modelId)) {
      return { ...params, prompt: systemAfterAssistantAsUser(params.prompt) };
    }
    // Same fallback as the provider's: `auto`, offering only the named tool.
    const only =
      params.toolChoice?.type === 'tool' ? params.toolChoice.toolName : null;
    return {
      ...params,
      prompt: systemAfterAssistantAsUser(params.prompt),
      toolChoice: { type: 'auto' },
      tools: only
        ? params.tools?.filter((t) => t.name === only)
        : params.tools,
    };
  },
};
