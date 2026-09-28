import { and, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { assistantTools, customTools } from '../db/schema.js';
import { composeSystemPrompt, type PromptAssistant } from './promptComposer.js';
import {
  streamChat,
  completeChatWithTools,
  type ChatMessage,
  type ToolDefinition,
  type WireToolCall,
} from './groqClient.js';
import { executeCustomTool } from './toolExecutor.js';

type CustomTool = typeof customTools.$inferSelect;

const MAX_TOOL_ROUNDS = 3;

async function loadToolsForAssistant(assistantId: string, accountId: string): Promise<CustomTool[]> {
  const rows = await db
    .select({ tool: customTools })
    .from(assistantTools)
    .innerJoin(customTools, eq(assistantTools.toolId, customTools.id))
    .where(and(eq(assistantTools.assistantId, assistantId), eq(customTools.accountId, accountId), eq(customTools.isEnabled, true)));
  return rows.map((r) => r.tool);
}

function toToolDefinition(tool: CustomTool): ToolDefinition {
  const params = (tool.parameters as Array<{ name: string; type: string; description?: string; required?: boolean }>) ?? [];
  const properties: ToolDefinition['parameters']['properties'] = {};
  const required: string[] = [];
  for (const p of params) {
    properties[p.name] = { type: p.type, description: p.description };
    if (p.required) required.push(p.name);
  }
  return {
    name: tool.name,
    description: tool.description,
    parameters: { type: 'object', properties, required },
  };
}

export interface AgentAssistant extends PromptAssistant {
  id: string;
  modelName: string;
  temperature: number;
  guardrails: string[];
  guidelines: string[];
}

/**
 * Runs one conversational turn: composes the system prompt, and — only if
 * this assistant has tools assigned — lets the model call them (up to
 * MAX_TOOL_ROUNDS) before producing its final, streamed reply. Assistants
 * with no tools skip straight to a single streamChat call, so the common
 * case pays no extra latency or Groq calls for this feature.
 */
export async function runAgentTurn(params: {
  accountId: string;
  assistant: AgentAssistant;
  history: ChatMessage[];
  userMessage: string;
  onToken: (delta: string) => void;
}): Promise<string> {
  const { accountId, assistant, history, userMessage, onToken } = params;
  // Knowledge-base retrieval (services/knowledgeBase.ts) is written but
  // deliberately not wired in here yet — its tables don't exist in the DB
  // and there's no admin UI to add documents, so calling it would only
  // break every turn. Re-add this call once that feature is actually built
  // and deployed end-to-end.
  const systemPrompt = composeSystemPrompt(assistant, assistant.guardrails, assistant.guidelines);
  const tools = await loadToolsForAssistant(assistant.id, accountId);

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...history,
    { role: 'user', content: userMessage },
  ];

  if (!tools.length) {
    return streamChat(messages, assistant.modelName, assistant.temperature, onToken);
  }

  const toolDefs = tools.map(toToolDefinition);
  const toolByName = new Map(tools.map((t) => [t.name, t]));

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const { content, toolCalls } = await completeChatWithTools(messages, assistant.modelName, assistant.temperature, toolDefs);

    if (!toolCalls.length) {
      // The model settled on a direct answer without needing this round's
      // tool pass — deliver it as-is rather than spending a second Groq
      // call just to re-stream text we already have.
      if (content) onToken(content);
      return content;
    }

    const wireCalls: WireToolCall[] = toolCalls.map((call) => ({
      id: call.id,
      type: 'function',
      function: { name: call.name, arguments: call.arguments },
    }));
    messages.push({ role: 'assistant', content: content || '', tool_calls: wireCalls });

    for (const call of toolCalls) {
      const tool = toolByName.get(call.name);
      let resultText: string;
      if (!tool) {
        resultText = `Unknown tool: ${call.name}`;
      } else {
        let args: Record<string, unknown> = {};
        try {
          args = call.arguments ? JSON.parse(call.arguments) : {};
        } catch {
          // Malformed arguments from the model — hand the tool an empty
          // object rather than crashing the turn.
        }
        const result = await executeCustomTool(tool, args);
        resultText = result.content;
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content: resultText });
    }
  }

  // Hit MAX_TOOL_ROUNDS still wanting to call tools — force a final,
  // streamed answer from whatever context has been gathered so far rather
  // than looping forever.
  return streamChat(messages, assistant.modelName, assistant.temperature, onToken);
}
