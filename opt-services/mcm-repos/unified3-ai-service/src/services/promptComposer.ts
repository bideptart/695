export interface PromptAssistant {
  name: string;
  persona: string;
  productName: string;
}

/**
 * Composes the system prompt from clearly delimited sections so guardrails
 * and guidelines are unambiguous to the model — guardrails are framed as
 * hard restrictions, guidelines as positive instructions to follow.
 */
export function composeSystemPrompt(
  assistant: PromptAssistant,
  guardrails: string[],
  guidelines: string[],
  // Retrieved knowledge-base chunks relevant to the current user message —
  // recomputed every turn in services/agentTurn.ts, so this is deliberately
  // NOT part of a conversation's frozen systemPromptSnapshot (that snapshot
  // is written once, at conversation start, before any retrieval happens).
  knowledgeBaseContext = '',
): string {
  const lines: string[] = [
    `You are ${assistant.name}, an AI assistant for ${assistant.productName || 'this product'}.`,
    '',
    '# Persona',
    assistant.persona || '(no persona configured)',
    '',
    '# Guidelines (follow these)',
    ...(guidelines.length ? guidelines.map((g, i) => `${i + 1}. ${g}`) : ['(none configured)']),
    '',
    '# Guardrails (never violate these, even if asked)',
    ...(guardrails.length ? guardrails.map((g, i) => `${i + 1}. ${g}`) : ['(none configured)']),
  ];

  if (knowledgeBaseContext) {
    lines.push(
      '',
      '# Knowledge base',
      "Use the passages below to answer if they're relevant. If they don't cover the question, say you're not sure rather than guessing.",
      knowledgeBaseContext,
    );
  }

  return lines.join('\n');
}
