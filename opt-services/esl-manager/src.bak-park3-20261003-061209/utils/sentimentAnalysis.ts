export type SentimentScores = {
  positive: number;
  neutral: number;
  negative: number;
};

export type SentimentResult = {
  label: string;
  scores: SentimentScores;
  provider: "azure";
  raw?: any;
};

const emptyScores = (): SentimentScores => ({
  positive: 0,
  neutral: 0,
  negative: 0,
});

const roundToTwoDecimals = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

export const toPercent = (value: number): number => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return 0;
  }

  const scaled = numeric <= 1 && numeric >= 0 ? numeric * 100 : numeric;
  const bounded = Math.max(0, Math.min(100, scaled));
  return roundToTwoDecimals(bounded);
};

export const toPercentScores = (
  scores?: Partial<SentimentScores> | null,
): SentimentScores => ({
  positive: toPercent(scores?.positive ?? 0),
  neutral: toPercent(scores?.neutral ?? 0),
  negative: toPercent(scores?.negative ?? 0),
});

const normalizeLanguage = (language?: string) => {
  const trimmed = (language || "").trim();
  if (!trimmed) {
    return "en";
  }

  const normalized = trimmed.replace("_", "-");
  return normalized.includes("-") ? normalized.split("-")[0] : normalized;
};

const normalizeEndpoint = (endpoint: string) => {
  let normalized = (endpoint || "").trim().replace(/^["']|["']$/g, "");

  if (!normalized) {
    return "";
  }

  if (normalized.startsWith("https//")) {
    normalized = normalized.replace("https//", "https://");
  } else if (normalized.startsWith("http//")) {
    normalized = normalized.replace("http//", "http://");
  }

  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  return normalized.replace(/\/+$/, "");
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const resolveAzureLanguageConfig = () => {
  const endpoint = normalizeEndpoint(process.env.AZURE_LANGUAGE_ENDPOINT || "");
  const key = (process.env.AZURE_LANGUAGE_KEY || "").trim().replace(/^["']|["']$/g, "");
  const sentimentApiVersion = (process.env.AZURE_LANGUAGE_API_VERSION || "2025-05-15-preview").trim();
  const summaryApiVersion = (process.env.AZURE_SUMMARY_API_VERSION || "2023-04-01").trim();
  const conversationSummaryApiVersion = (
    process.env.AZURE_CONVERSATION_SUMMARY_API_VERSION || "2024-11-15-preview"
  ).trim();

  return {
    endpoint,
    key,
    sentimentApiVersion,
    summaryApiVersion,
    conversationSummaryApiVersion,
  };
};

export const analyzeAzureSentiment = async ({
  text,
  language = "en",
}: {
  text: string;
  language?: string;
}): Promise<SentimentResult | null> => {
  const normalizedText = (text || "").trim();
  if (!normalizedText) {
    return null;
  }

  const { endpoint, key, sentimentApiVersion } = resolveAzureLanguageConfig();
  if (!endpoint || !key) {
    console.warn(
      `[AZURE SENTIMENT] skipped missing-config endpoint=${endpoint ? "set" : "missing"} key=${key ? "set" : "missing"}`,
    );
    return null;
  }

  const response = await fetch(
    `${endpoint}/language/:analyze-text?api-version=${sentimentApiVersion}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Ocp-Apim-Subscription-Key": key,
      },
      body: JSON.stringify({
        kind: "SentimentAnalysis",
        parameters: {
          modelVersion: "latest",
          opinionMining: true,
        },
        analysisInput: {
          documents: [
            {
              id: "1",
              language: normalizeLanguage(language),
              text: normalizedText,
            },
          ],
        },
      }),
    },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Azure sentiment request failed (${response.status}): ${body}`);
  }

  const payload: any = await response.json();
  const document = payload?.results?.documents?.[0];
  if (!document?.sentiment) {
    return null;
  }

  return {
    label: String(document.sentiment),
    scores: {
      positive: Number(document?.confidenceScores?.positive || 0),
      neutral: Number(document?.confidenceScores?.neutral || 0),
      negative: Number(document?.confidenceScores?.negative || 0),
    },
    provider: "azure",
    raw: document,
  };
};

const normalizeAzureConversationRole = (role?: string): "Agent" | "Customer" | "" => {
  switch (String(role || "").trim().toLowerCase()) {
    case "agent":
      return "Agent";
    case "customer":
    case "caller":
      return "Customer";
    default:
      return "";
  }
};

const azureConversationRole = (turn: any): "Agent" | "Customer" => {
  const explicitRole = normalizeAzureConversationRole(
    turn?.speakerDetails?.role || turn?.role,
  );
  if (explicitRole) {
    return explicitRole;
  }

  const speaker = String(turn?.speaker || "").trim().toLowerCase();
  if (speaker.includes("agent")) {
    return "Agent";
  }
  if (speaker.includes("customer") || speaker.includes("caller")) {
    return "Customer";
  }
  return speaker === "0" ? "Agent" : "Customer";
};

const buildAzureConversationItems = (conversation?: any[]) => {
  const participantBySpeaker = new Map<string, string>();
  let nextAgent = 1;
  let nextCustomer = 1;

  return (conversation || [])
    .map((turn) => ({
      ...turn,
      text: String(turn?.text || "").trim(),
    }))
    .filter((turn) => Boolean(turn.text))
    .map((turn, index) => {
      const role = azureConversationRole(turn);
      const speakerKey =
        String(turn?.speaker || "").trim()
        || String(turn?.speakerIndex ?? "").trim()
        || `${role}_${index + 1}`;
      let participantId = participantBySpeaker.get(speakerKey);
      if (!participantId) {
        if (role === "Agent") {
          participantId = `Agent_${nextAgent++}`;
        } else {
          participantId = `Customer_${nextCustomer++}`;
        }
        participantBySpeaker.set(speakerKey, participantId);
      }

      return {
        text: turn.text,
        id: String(index + 1),
        role,
        participantId,
      };
    });
};

const extractConversationalSummary = (payload: any): string => {
  const byAspect: Record<string, string[]> = {};
  const fallback: string[] = [];

  for (const task of payload?.tasks?.items || []) {
    for (const conversation of task?.results?.conversations || []) {
      for (const summary of conversation?.summaries || []) {
        const text = String(summary?.text || "").trim();
        if (!text) {
          continue;
        }
        const aspect = String(summary?.aspect || "summary").trim().toLowerCase();
        byAspect[aspect] = byAspect[aspect] || [];
        byAspect[aspect].push(text);
        fallback.push(text);
      }
    }
  }

  let parts = [
    ...(byAspect.issue || []),
    ...(byAspect.resolution || []),
  ];
  if (parts.length === 0) {
    parts = [
      ...(byAspect.recap || []),
      ...(byAspect.narrative || []),
      ...(byAspect.summary || []),
    ];
  }
  if (parts.length === 0) {
    parts = fallback;
  }

  return parts.join(" ").trim();
};

const analyzeAzureConversationSummary = async ({
  conversation,
  language,
  endpoint,
  key,
  apiVersion,
}: {
  conversation?: any[];
  language: string;
  endpoint: string;
  key: string;
  apiVersion: string;
}): Promise<string> => {
  const conversationItems = buildAzureConversationItems(conversation);
  if (conversationItems.length === 0) {
    return "";
  }

  const response = await fetch(
    `${endpoint}/language/analyze-conversations/jobs?api-version=${apiVersion}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Ocp-Apim-Subscription-Key": key,
      },
      body: JSON.stringify({
        displayName: "esl-manager-conversation-summary",
        analysisInput: {
          conversations: [
            {
              conversationItems,
              modality: "text",
              id: "conversation1",
              language: normalizeLanguage(language),
            },
          ],
        },
        tasks: [
          {
            taskName: "Issue",
            kind: "ConversationalSummarizationTask",
            parameters: {
              summaryAspects: ["issue"],
            },
          },
          {
            taskName: "Resolution",
            kind: "ConversationalSummarizationTask",
            parameters: {
              summaryAspects: ["resolution"],
              sentenceCount: 1,
            },
          },
          {
            taskName: "Recap",
            kind: "ConversationalSummarizationTask",
            parameters: {
              summaryAspects: ["recap"],
            },
          },
        ],
      }),
    },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Azure conversation summary job create failed (${response.status}): ${body}`);
  }

  const operationLocation =
    response.headers.get("operation-location")
    || response.headers.get("Operation-Location");
  if (!operationLocation) {
    throw new Error("Azure conversation summary job missing operation-location header");
  }

  for (let attempt = 0; attempt < 40; attempt++) {
    await sleep(2000);
    const pollResponse = await fetch(operationLocation, {
      method: "GET",
      headers: {
        "Ocp-Apim-Subscription-Key": key,
      },
    });

    if (!pollResponse.ok) {
      const body = await pollResponse.text();
      throw new Error(`Azure conversation summary job poll failed (${pollResponse.status}): ${body}`);
    }

    const pollPayload: any = await pollResponse.json();
    const status = String(pollPayload?.status || "").toLowerCase();
    if (status === "succeeded") {
      return extractConversationalSummary(pollPayload);
    }
    if (status === "failed" || status === "cancelled" || status === "canceled") {
      throw new Error(`Azure conversation summary job ended with status=${status}: ${JSON.stringify(pollPayload)}`);
    }
  }

  throw new Error("Azure conversation summary job timed out waiting for completion");
};

export const analyzeAzureSummary = async ({
  text,
  conversation,
  language = "en",
}: {
  text: string;
  conversation?: any[];
  language?: string;
}): Promise<string> => {
  const normalizedText = (text || "").trim();
  if (!normalizedText) {
    return "";
  }

  const {
    endpoint,
    key,
    summaryApiVersion,
    conversationSummaryApiVersion,
  } = resolveAzureLanguageConfig();

  if (!endpoint || !key) {
    console.warn(
      `[AZURE SUMMARY] skipped missing-config endpoint=${endpoint ? "set" : "missing"} key=${key ? "set" : "missing"}`,
    );
    return "";
  }

  try {
    const conversationSummary = await analyzeAzureConversationSummary({
      conversation,
      language,
      endpoint,
      key,
      apiVersion: conversationSummaryApiVersion,
    });
    if (conversationSummary) {
      return conversationSummary;
    }
    if (conversation?.length) {
      console.warn(
        `[AZURE SUMMARY] conversational summary returned empty; falling back to text summary turns=${conversation.length}`,
      );
    }
  } catch (err) {
    if (conversation?.length) {
      console.warn(
        "[AZURE SUMMARY] conversational summary failed; falling back to text summary:",
        err?.message || err,
      );
    }
  }

  try {
    const response = await fetch(
      `${endpoint}/language/analyze-text/jobs?api-version=${summaryApiVersion}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Ocp-Apim-Subscription-Key": key,
        },
        body: JSON.stringify({
          displayName: "esl-manager-summary",
          analysisInput: {
            documents: [
              {
                id: "1",
                language: normalizeLanguage(language),
                text: normalizedText,
              },
            ],
          },
          tasks: [
            {
              kind: "AbstractiveSummarization",
              taskName: "summaryTask",
            },
          ],
        }),
      },
    );

    if (!response.ok) {
      const body = await response.text();
      console.error(`Azure summary job create failed (${response.status}): ${body}`);
      return "";
    }

    const operationLocation =
      response.headers.get("operation-location")
      || response.headers.get("Operation-Location");
    if (!operationLocation) {
      console.error("Azure summary job missing operation-location header");
      return "";
    }

    for (let attempt = 0; attempt < 30; attempt++) {
      await sleep(1000);
      const pollResponse = await fetch(operationLocation, {
        method: "GET",
        headers: {
          "Ocp-Apim-Subscription-Key": key,
        },
      });

      if (!pollResponse.ok) {
        const body = await pollResponse.text();
        console.error(`Azure summary job poll failed (${pollResponse.status}): ${body}`);
        return "";
      }

      const pollPayload: any = await pollResponse.json();
      const status = String(pollPayload?.status || "").toLowerCase();

      if (status === "succeeded") {
        const summaries =
          pollPayload?.tasks?.items?.[0]?.results?.documents?.[0]?.summaries;
        if (Array.isArray(summaries) && summaries.length > 0) {
          const summaryText = summaries
            .map((item) => String(item?.text || "").trim())
            .filter(Boolean)
            .join(" ");
          return summaryText || "";
        }
        return "";
      }

      if (status === "failed" || status === "cancelled") {
        console.error(
          `Azure summary job ended with status=${status}: ${JSON.stringify(pollPayload)}`,
        );
        return "";
      }
    }

    console.error("Azure summary job timed out waiting for completion");
    return "";
  } catch (err) {
    console.error("Azure summary request error:", err?.message || err);
    return "";
  }
};

export const extractStoredSentiment = (
  sentimentResult: SentimentResult | null,
  fallback: any,
) => {
  if (sentimentResult?.raw) {
    return sentimentResult.raw;
  }
  if (sentimentResult?.label) {
    return sentimentResult.label;
  }
  return fallback;
};

export const formatSentimentLabelWithConfidence = (
  sentimentResult: SentimentResult | null,
  fallback = "",
): string => {
  if (!sentimentResult?.label) {
    return fallback;
  }

  const label = String(sentimentResult.label).trim();
  const confidenceRaw = sentimentResult?.scores?.[label as keyof SentimentScores];
  const confidence =
    typeof confidenceRaw === "number" && Number.isFinite(confidenceRaw)
      ? confidenceRaw
      : 0;

  return `${label} (confidence: ${confidence.toFixed(2)})`;
};
