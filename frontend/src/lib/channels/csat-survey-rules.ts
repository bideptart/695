/**
 * Shared conversion between the CSAT settings screens' UI shape and
 * `Inbox#csat_config['survey_rules']`, the label-based filter
 * `CsatSurveyService#label_filter_passes?` actually reads on the
 * inbox-api backend (`{ operator: 'contains' | 'does_not_contain',
 * values: string[] }`).
 *
 * Gap-audit fix: every one of the settings screens that has a CSAT tab
 * (website/social/rcs/email/captain's inbox-detail) used to write this
 * under a *different* key entirely -- `csat_config.survey_rule` (singular)
 * shaped `{ condition, labels }` -- which the backend never reads, so the
 * label filter was silently a no-op everywhere, and none of those screens
 * actually rendered a control to set it anyway (always just a hardcoded
 * `{ condition: 'any', labels: [] }` default). Centralized here (rather
 * than re-implementing the same mapping five times, which is how the
 * original mismatch happened) so every settings screen reads/writes the
 * exact same wire shape the backend expects.
 */
export type CsatSurveyRuleOperator = 'contains' | 'does_not_contain';

/** The UI-facing shape settings screens keep in local state. */
export interface CsatSurveyRuleUi {
  operator: CsatSurveyRuleOperator;
  labelTitles: string[];
}

/** The wire shape stored at `csat_config.survey_rules` on the backend. */
export interface CsatSurveyRulesApi {
  operator: CsatSurveyRuleOperator;
  values: string[];
}

export const DEFAULT_CSAT_SURVEY_RULE_UI: CsatSurveyRuleUi = { operator: 'contains', labelTitles: [] };

/** Reads `csat_config.survey_rules` off an inbox's raw CSAT config into
 * the UI shape above. Tolerant of a missing/malformed value (including
 * the old, incorrect `survey_rule` key some inboxes may still have saved
 * before this fix) -- falls back to "no filter configured" rather than
 * throwing, since this is rendered straight from server data. */
export function csatSurveyRuleFromConfig(csatConfig: Record<string, any> | null | undefined): CsatSurveyRuleUi {
  const raw = csatConfig?.survey_rules;
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CSAT_SURVEY_RULE_UI };

  const operator: CsatSurveyRuleOperator = raw.operator === 'does_not_contain' ? 'does_not_contain' : 'contains';
  const labelTitles = Array.isArray(raw.values) ? raw.values.filter((v: unknown): v is string => typeof v === 'string') : [];
  return { operator, labelTitles };
}

/** Converts the UI shape back to the `survey_rules` wire shape for a
 * PATCH /api/inboxes body. An empty `labelTitles` list is sent as an
 * empty `values` array -- CsatSurveyService already treats that as "no
 * filter" (`return true if values.blank?`), matching Chatwoot's own
 * fallback when no rule is configured. */
export function csatSurveyRuleToConfig(rule: CsatSurveyRuleUi): CsatSurveyRulesApi {
  return { operator: rule.operator, values: rule.labelTitles };
}
