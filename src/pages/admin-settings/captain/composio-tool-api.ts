import { CAPTAIN_API_BASE } from '@/lib/captain-api';

type ComposioLinkTool = {
  kind?: string;
  id?: string | number;
  assistant_tool_id?: number | string | null;
};

export const composioAssistantToolUrl = (tool: ComposioLinkTool): string | null => {
  const idText = String(tool.id ?? '');
  const isComposio = tool.kind === 'composio' || idText.startsWith('composio-');
  if (!isComposio) return null;
  const raw = tool.assistant_tool_id ?? idText.replace(/^composio-/, '');
  const id = Number(raw);
  if (!Number.isFinite(id) || id <= 0) return null;
  return `${CAPTAIN_API_BASE}/composio/assistant-tools/${id}`;
};
