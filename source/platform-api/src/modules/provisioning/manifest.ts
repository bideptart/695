// What a finished tenant database looks like.
//
// Derived from default-api's tenant migration set as it stands on 104.194.8.181
// (read-only, 21 September 2026). Each entry names the migration that produces
// it, so the observer can say which migration is missing rather than only that
// something is.
//
// There is no migrations ledger inside a tenant database. Nothing records which
// tenant migrations ran. So presence of the result is the only evidence there
// is, and this manifest is the expected result.

export interface ManifestTable {
  table: string;
  migration: string;
}

export interface ManifestColumn {
  table: string;
  column: string;
  migration: string;
  /** Minimum character length, for the columns the ingest overflows when they are narrow. */
  minLength?: number;
}

export const MANIFEST_VERSION = '181-20260921';

export const EXPECTED_TABLES: readonly ManifestTable[] = Object.freeze([
  { table: 'call_forwarding_template', migration: '20241206080341-create-call-forwarding-table' },
  { table: 'call_history', migration: '20241206080341-create-call_history-table' },
  { table: 'contacts', migration: '20241206080341-create-contacts-table' },
  { table: 'ivrfiles', migration: '20241206080341-create-ivr-file-table' },
  { table: 'ivrs', migration: '20241206080341-create-ivr-table' },
  { table: 'user_template', migration: '20241206080341-create-user-template-table' },
  { table: 'ring_groups', migration: '20241206080552-create-ring-groups-table' },
  { table: 'ai_receptionists', migration: '20260406090000-create-ai-receptionists-table' },
  { table: 'ai_chat_agents_new', migration: '20260409130000-create-ai-chat-agents-new-table' },
  { table: 'ai_knowledge_bases', migration: '20260706150000-create-ai-knowledge-base-tables' },
  { table: 'ai_knowledge_chunks', migration: '20260706150000-create-ai-knowledge-base-tables' },
  { table: 'ai_agent_integrations', migration: '20260706162000-create-ai-agent-integrations-table' },
  { table: 'company_settings', migration: '20260903000000-create-company-settings-tables' },
  { table: 'company_settings_history', migration: '20260903000000-create-company-settings-tables' },
]);

/**
 * The columns the CDR ingest writes. A tenant born without them fails its first
 * call insert, and because one bad file aborted the whole run it stalled call
 * history for every tenant on 15 September 2026.
 */
export const EXPECTED_COLUMNS: readonly ManifestColumn[] = Object.freeze([
  { table: 'call_history', column: 'vm_target_extension', migration: '20260915000000-call-history-ingest-columns' },
  { table: 'call_history', column: 'mos', migration: '20260915000000-call-history-ingest-columns' },
  { table: 'call_history', column: 'quality_percentage', migration: '20260915000000-call-history-ingest-columns' },
  { table: 'call_history', column: 'jitter_ms', migration: '20260915000000-call-history-ingest-columns' },
  { table: 'call_history', column: 'packet_loss_pct', migration: '20260915000000-call-history-ingest-columns' },
  { table: 'call_history', column: 'rtp_packets', migration: '20260915000000-call-history-ingest-columns' },
  { table: 'call_history', column: 'sentiment', migration: '20260508133000-add-sentiment-column-to-call-history-table' },
  { table: 'call_history', column: 'ai_session_id', migration: '20260508133000-add-sentiment-column-to-call-history-table' },
  { table: 'call_history', column: 'ai_agent_id', migration: '20260508133000-add-sentiment-column-to-call-history-table' },
]);

/** Columns that exist but are too narrow for what the ingest writes into them. */
export const MINIMUM_WIDTHS: readonly ManifestColumn[] = Object.freeze([
  { table: 'call_history', column: 'caller_id_number', migration: '20260915000000-call-history-ingest-columns', minLength: 100 },
  { table: 'call_history', column: 'display_caller_number', migration: '20260915000000-call-history-ingest-columns', minLength: 100 },
  { table: 'call_history', column: 'hangup_cause', migration: '20260915000000-call-history-ingest-columns', minLength: 30 },
]);

/** Migration order, so the observer can name the EARLIEST one whose result is absent. */
export const MIGRATION_ORDER: readonly string[] = Object.freeze(
  [
    ...new Set([
      ...EXPECTED_TABLES.map((t) => t.migration),
      ...EXPECTED_COLUMNS.map((c) => c.migration),
      ...MINIMUM_WIDTHS.map((c) => c.migration),
    ]),
  ].sort(),
);

export const EXPECTED_TABLE_NAMES: readonly string[] = Object.freeze(
  EXPECTED_TABLES.map((t) => t.table),
);

/** The earliest migration in the set, so a report names a cause rather than a symptom. */
export function earliestMigration(migrations: readonly string[]): string | null {
  if (migrations.length === 0) return null;
  const ranked = migrations
    .map((m) => ({ m, index: MIGRATION_ORDER.indexOf(m) }))
    .sort((a, b) => (a.index === b.index ? a.m.localeCompare(b.m) : a.index - b.index));
  return (ranked[0] as { m: string }).m;
}
