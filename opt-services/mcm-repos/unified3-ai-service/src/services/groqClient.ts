import Groq from 'groq-sdk';
import { env } from '../config/env.js';

// Kept in sync with Groq's currently active chat-capable models (checked
// live via GET https://api.groq.com/openai/v1/models — Groq's catalog
// rotates over time, so re-verify before adding to this list).
export const ALLOWED_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'] as const;
export type AllowedModel = (typeof ALLOWED_MODELS)[number];
export const DEFAULT_MODEL: AllowedModel = 'openai/gpt-oss-120b';

export function isAllowedModel(model: string): model is AllowedModel {
  return (ALLOWED_MODELS as readonly string[]).includes(model);
}

const groq = new Groq({ apiKey: env.GROQ_API_KEY });

// The wire shape a tool-calling assistant message carries — kept identical
// to OpenAI/Groq's own `tool_calls` field (not the simpler `ToolCall` below)
// since this is round-tripped back to the API verbatim on the next request.
export interface WireToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  // Set on an 'assistant' message that requested tool calls, and on the
  // resulting 'tool' messages so the model can match results back up.
  tool_call_id?: string;
  tool_calls?: WireToolCall[];
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description?: string }>;
    required: string[];
  };
}

/** Simplified shape handed back to callers deciding which tools to run. */
export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export class GroqRateLimitError extends Error {
  constructor() {
    super('Groq rate limit reached — try again shortly.');
    this.name = 'GroqRateLimitError';
  }
}

function isRateLimitError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'status' in err && (err as { status?: number }).status === 429;
}

export async function completeChat(
  messages: ChatMessage[],
  model: string,
  temperature: number,
): Promise<string> {
  try {
    const completion = await groq.chat.completions.create({
      model,
      temperature,
      messages: messages as Groq.Chat.Completions.ChatCompletionMessageParam[],
      stream: false,
    });
    return completion.choices[0]?.message?.content ?? '';
  } catch (err) {
    if (isRateLimitError(err)) throw new GroqRateLimitError();
    throw err;
  }
}

/**
 * A non-streaming "decide what to do" turn. Used only when the assistant has
 * tools available — if the model wants to call one, its answer can't be
 * streamed anyway (there's nothing user-facing to show yet), so this trades
 * streaming for the ability to inspect tool_calls before committing to a
 * final, streamed reply (see services/agentTurn.ts).
 */
export async function completeChatWithTools(
  messages: ChatMessage[],
  model: string,
  temperature: number,
  tools: ToolDefinition[],
): Promise<{ content: string; toolCalls: ToolCall[] }> {
  try {
    const completion = await groq.chat.completions.create({
      model,
      temperature,
      messages: messages as Groq.Chat.Completions.ChatCompletionMessageParam[],
      tools: tools.map((tool) => ({ type: 'function' as const, function: tool })),
      stream: false,
    });
    const message = completion.choices[0]?.message;
    const toolCalls: ToolCall[] = (message?.tool_calls ?? [])
      .filter((call): call is typeof call & { type: 'function' } => call.type === 'function')
      .map((call) => ({ id: call.id, name: call.function.name, arguments: call.function.arguments }));
    return { content: message?.content ?? '', toolCalls };
  } catch (err) {
    if (isRateLimitError(err)) throw new GroqRateLimitError();
    throw err;
  }
}

export async function streamChat(
  messages: ChatMessage[],
  model: string,
  temperature: number,
  onToken: (delta: string) => void,
): Promise<string> {
  try {
    const stream = await groq.chat.completions.create({
      model,
      temperature,
      messages: messages as Groq.Chat.Completions.ChatCompletionMessageParam[],
      stream: true,
    });
    let full = '';
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content ?? '';
      if (delta) {
        full += delta;
        onToken(delta);
      }
    }
    return full;
  } catch (err) {
    if (isRateLimitError(err)) throw new GroqRateLimitError();
    throw err;
  }
}
