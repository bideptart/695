import axios from "axios";
import { sequelize } from "@/config/database";

const TYPESAFE_URL = process.env.TYPESAFE_API_URL || "https://api.typesafe.ai/v1/systemone";
const TYPESAFE_MODEL = process.env.TYPESAFE_MODEL || "jev-latest";
const TIMEOUT_MS = 25000;

export type QualityEvaluation = {
    call_uuid: string;
    agent_uuid: string | null;
    agent_name: string | null;
    issue_resolved: boolean | null;
    policy_adherence: boolean | null;
    factual_consistency: boolean | null;
    escalation_needed: boolean | null;
    sentiment: "positive" | "neutral" | "negative" | "mixed" | null;
    predicted_csat: number | null;
    tags: string[];
    confidence: number | null;
    evaluated_at: string;
};

const ensureTable = async () => sequelize.query(`CREATE TABLE IF NOT EXISTS ai_quality_evaluations (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
 company_uuid VARCHAR(36) NOT NULL,
 call_uuid VARCHAR(64) NOT NULL,
 agent_uuid VARCHAR(36) NULL,
 agent_name VARCHAR(160) NULL,
 issue_resolved TINYINT(1) NULL,
 policy_adherence TINYINT(1) NULL,
 factual_consistency TINYINT(1) NULL,
 escalation_needed TINYINT(1) NULL,
 sentiment VARCHAR(16) NULL,
 predicted_csat DECIMAL(4,2) NULL,
 tags TEXT NULL,
 confidence DECIMAL(5,4) NULL,
 provider_model VARCHAR(80) NULL,
 evaluated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (id),
 UNIQUE KEY ai_quality_company_call (company_uuid, call_uuid),
 KEY ai_quality_company_date (company_uuid, evaluated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

const noul = (answer: any): boolean | null => {
    const value = Number(answer?.noul);
    if (!Number.isFinite(value)) return null;
    return value >= 0.5;
};
const confidence = (answer: any): number | null => {
    const value = Number(answer?.confidence);
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : null;
};

export const evaluateCallQuality = async (input: {
    companyUuid: string;
    callUuid: string;
    agentUuid?: string | null;
    agentName?: string | null;
    transcript: string;
    tags?: string[];
}): Promise<QualityEvaluation> => {
    const key = String(process.env.TYPESAFE_API_KEY || "").trim();
    if (!key) throw new Error("TypeSafe is not configured for this environment.");
    if (!input.companyUuid || !input.callUuid) throw new Error("Missing interaction identity.");
    const transcript = String(input.transcript || "").trim().slice(-16000);
    if (transcript.length < 120) throw new Error("This interaction has too little evidence to evaluate.");

    const state = JSON.stringify({
        channel: "voice",
        transcript,
        instruction: "Judge only the supplied interaction. Do not infer events or policies that are not present.",
    });
    const questions = {
        issue_resolved: { type: "noul", instructions: "The customer's need was resolved or reliably set in motion by the end of the interaction.", criteria: { true: "The need was completed or a concrete owned next step was agreed", false: "The need remained open, unclear, or depended on an unowned step" } },
        policy_adherence: { type: "noul", instructions: "The agent followed every policy or required procedure explicitly evidenced in the interaction.", criteria: { true: "No evidenced requirement was skipped or violated", false: "An evidenced requirement was skipped or violated" } },
        factual_consistency: { type: "noul", instructions: "The agent's statements are consistent with facts and tool results explicitly present in the interaction.", criteria: { true: "Every checkable statement matches the supplied evidence", false: "At least one checkable statement conflicts with the supplied evidence" } },
        escalation_needed: { type: "noul", instructions: "A supervisor or another person must follow up after this interaction.", criteria: { true: "An unresolved need, missing approval, complaint, risk, or commitment remains", false: "Nothing remains that requires human intervention" } },
        customer_sentiment: { type: "choice", instructions: "What is the customer's sentiment at the close of the interaction?", criteria: { positive: "Pleased or grateful", neutral: "Matter-of-fact", negative: "Dissatisfied, frustrated, or angry", mixed: "Clearly conflicting positive and negative feelings" } },
        predicted_csat: { type: "score", instructions: "Predict the customer's satisfaction with this interaction.", criteria: ["Very dissatisfied", "Dissatisfied", "Neutral", "Satisfied", "Very satisfied"] },
    };

    const response = await axios.post(TYPESAFE_URL, { state, model: TYPESAFE_MODEL, questions }, {
        timeout: TIMEOUT_MS,
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    });
    const answers = response?.data?.answers || {};
    const confidenceValues = ["customer_sentiment", "predicted_csat"].map((k) => confidence(answers[k])).filter((v): v is number => v !== null);
    const result: QualityEvaluation = {
        call_uuid: input.callUuid,
        agent_uuid: String(input.agentUuid || "").trim() || null,
        agent_name: String(input.agentName || "").trim() || null,
        issue_resolved: noul(answers.issue_resolved),
        policy_adherence: noul(answers.policy_adherence),
        factual_consistency: noul(answers.factual_consistency),
        escalation_needed: noul(answers.escalation_needed),
        sentiment: ["positive", "neutral", "negative", "mixed"].includes(answers.customer_sentiment?.choice) ? answers.customer_sentiment.choice : null,
        predicted_csat: Number.isFinite(Number(answers.predicted_csat?.score)) ? Number(answers.predicted_csat.score) : null,
        tags: (input.tags || []).map(String).map((v) => v.trim()).filter(Boolean).slice(0, 12),
        confidence: confidenceValues.length ? confidenceValues.reduce((a, b) => a + b, 0) / confidenceValues.length : null,
        evaluated_at: new Date().toISOString(),
    };

    await ensureTable();
    await sequelize.query(`INSERT INTO ai_quality_evaluations
      (company_uuid, call_uuid, agent_uuid, agent_name, issue_resolved, policy_adherence, factual_consistency, escalation_needed, sentiment, predicted_csat, tags, confidence, provider_model)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE agent_uuid=VALUES(agent_uuid), agent_name=VALUES(agent_name), issue_resolved=VALUES(issue_resolved), policy_adherence=VALUES(policy_adherence), factual_consistency=VALUES(factual_consistency), escalation_needed=VALUES(escalation_needed), sentiment=VALUES(sentiment), predicted_csat=VALUES(predicted_csat), tags=VALUES(tags), confidence=VALUES(confidence), provider_model=VALUES(provider_model), evaluated_at=CURRENT_TIMESTAMP`, {
        replacements: [input.companyUuid, input.callUuid, result.agent_uuid, result.agent_name, result.issue_resolved, result.policy_adherence, result.factual_consistency, result.escalation_needed, result.sentiment, result.predicted_csat, JSON.stringify(result.tags), result.confidence, String(response?.data?.model || TYPESAFE_MODEL)],
    });
    return result;
};

const pct = (part: number, whole: number) => whole ? Math.round((part / whole) * 100) : null;
export const getQualityReport = async (companyUuid: string, from: string, to: string) => {
    if (!companyUuid) throw new Error("Missing company.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new Error("Choose a valid date range.");
    await ensureTable();
    const [dbRows]: any = await sequelize.query(`SELECT call_uuid, agent_uuid, agent_name, issue_resolved, policy_adherence, factual_consistency, escalation_needed, sentiment, predicted_csat, tags, confidence, evaluated_at
      FROM ai_quality_evaluations WHERE company_uuid = ? AND evaluated_at >= ? AND evaluated_at < DATE_ADD(?, INTERVAL 1 DAY)
      ORDER BY evaluated_at DESC LIMIT 2000`, { replacements: [companyUuid, from, to] });
    const rows = (dbRows || []).map((row: any) => ({
        call_uuid: row.call_uuid,
        occurred_at: row.evaluated_at ? new Date(row.evaluated_at).toISOString() : null,
        agent_uuid: row.agent_uuid || null,
        agent_name: row.agent_name || null,
        contact: null,
        issue_resolved: row.issue_resolved == null ? null : Boolean(row.issue_resolved),
        policy_adherence: row.policy_adherence == null ? null : Boolean(row.policy_adherence),
        factual_consistency: row.factual_consistency == null ? null : Boolean(row.factual_consistency),
        escalation_needed: row.escalation_needed == null ? null : Boolean(row.escalation_needed),
        sentiment: row.sentiment || null,
        predicted_csat: row.predicted_csat == null ? null : Number(row.predicted_csat),
        tags: (() => { try { const tags=JSON.parse(row.tags || "[]"); return Array.isArray(tags) ? tags : []; } catch { return []; } })(),
        confidence: row.confidence == null ? null : Number(row.confidence),
    }));
    const countTrue = (key: string) => rows.filter((row: any) => row[key] === true).length;
    const csat = rows.map((r: any) => r.predicted_csat).filter((v: any) => Number.isFinite(v));
    return { summary: {
        evaluated: rows.length,
        issue_resolved_pct: pct(countTrue("issue_resolved"), rows.filter((r: any) => r.issue_resolved != null).length),
        policy_adherence_pct: pct(countTrue("policy_adherence"), rows.filter((r: any) => r.policy_adherence != null).length),
        escalation_pct: pct(countTrue("escalation_needed"), rows.filter((r: any) => r.escalation_needed != null).length),
        avg_predicted_csat: csat.length ? csat.reduce((a: number, b: number) => a + b, 0) / csat.length : null,
    }, rows };
};
