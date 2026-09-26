import fs from "node:fs";

const envPath = "/opt/mcm-livekit/secrets/.env";
const env = {};
for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
  const index = trimmed.indexOf("=");
  env[trimmed.slice(0, index)] = trimmed.slice(index + 1).replace(/^['"]|['"]$/g, "");
}

const apiBaseUrl = String(env.MCM_API_BASE_URL || "").replace(/\/+$/, "");
const privateToken = String(env.MCM_PRIVATE_CALL_SECRET || env.PRIVATE_CALL_SECRET || "").trim();
const widgetKey = process.argv[2] || "";
const query = process.argv.slice(3).join(" ") || "what information is in the knowledge base?";

const normalizeIds = (...values) => {
  const ids = [];
  const add = (value) => {
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) return value.forEach(add);
    if (typeof value === "object") return add(value.uuid || value.ingestionId || value.knowledge_base_uuid || value.id);
    const text = String(value || "").trim();
    if (!text) return;
    if ((text.startsWith("[") && text.endsWith("]")) || (text.startsWith("{") && text.endsWith("}"))) {
      try {
        return add(JSON.parse(text));
      } catch {}
    }
    text.split(",").map((part) => part.trim()).filter(Boolean).forEach((part) => ids.push(part));
  };
  values.forEach(add);
  return Array.from(new Set(ids));
};

const postJson = async (path, body) => {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${privateToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: response.status, data };
};

if (!apiBaseUrl || !privateToken || !widgetKey) {
  console.error("Missing api base, private token, or widget key.");
  process.exit(1);
}

const runtime = await postJson("/api/ai/runtime/agent-data", { widgetKey });
console.log("runtime_status", runtime.status);
const result = runtime.data?.data?.result || {};
const agent = result.agent || {};
const company = result.company || {};
const selectedKbIds = normalizeIds(
  agent.text_uuid,
  agent.url_uuid,
  agent.pdf_uuid,
  agent.ingestionIds,
  agent.knowledgeBaseIds,
  agent.knowledge_base_uuids,
  agent.kb_uuids,
  agent.knowledgeBase?.ids,
  agent.knowledgeBase?.knowledge_base_uuids,
);

console.log(JSON.stringify({
  agent: {
    uuid: agent.uuid || agent.agent_uuid,
    name: agent.agentName || agent.name,
    status: agent.status,
    text_uuid: agent.text_uuid,
    url_uuid: agent.url_uuid,
    pdf_uuid: agent.pdf_uuid,
    ingestionIds: agent.ingestionIds,
    knowledgeBase: agent.knowledgeBase,
    selectedKbIds,
  },
  company,
}, null, 2));

const search = await postJson("/api/ai/kb/search", {
  agentId: agent.uuid || agent.agent_uuid,
  company_uuid: company.uuid,
  query,
  limit: 5,
  ...(selectedKbIds.length ? { knowledge_base_uuids: selectedKbIds } : {}),
});
console.log("search_status", search.status);
const chunks = search.data?.data?.result?.chunks || [];
console.log(JSON.stringify({
  error: search.data?.error || null,
  knowledge_base_uuids: search.data?.data?.result?.knowledge_base_uuids,
  chunkCount: chunks.length,
  chunks: chunks.map((chunk) => ({
    chunk_uuid: chunk.chunk_uuid,
    kb_uuid: chunk.kb_uuid,
    source_type: chunk.source_type,
    source_url: chunk.source_url,
    score: chunk.score,
    content: String(chunk.content || "").slice(0, 220),
  })),
}, null, 2));
