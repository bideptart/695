/**
 * Why a preview ended, so the report can tell an agent's decision apart from
 * the clock running out.
 *
 * The problem this fixes. A preview lead leaves the agent's screen two ways:
 * the agent presses Skip, or the thirty-second countdown reaches zero and the
 * lead is returned to the pool. Both paths call the same handler and both
 * wrote the same `preview_skipped` row, with nothing on the row to separate
 * them - so "148 skipped of 240 offered" could mean an agent rejecting leads
 * or an agent who never saw them, and the two ask for opposite fixes.
 *
 * The lead row already knows (`lastSkipStatus` is NOT_DIALED for the
 * countdown and SKIPPED for the agent), but it keeps only the LAST skip per
 * lead, so it cannot count a day's work. The event row is the one that can,
 * and it is the one that was missing the answer.
 *
 * The words are deliberately not the wire status: a report says "returned on
 * timeout", not "NOT_DIALED".
 */

/** The wire status the contact card sends when a preview ends. */
export type PreviewSkipWireStatus = 'SKIPPED' | 'NOT_DIALED';

/**
 * 'timeout'  the countdown reached zero and the lead went back to the pool;
 *            nobody chose anything.
 * 'agent'    a person pressed Skip.
 * ''         an event written before this field existed. Never guessed at:
 *            an unknown reason is reported as unknown, because calling it an
 *            agent skip would overstate how much choosing agents are doing,
 *            and calling it a timeout would invent a fault.
 */
export type PreviewEndReason = 'timeout' | 'agent' | '';

export const previewSkipReason = (status: unknown): PreviewEndReason =>
  String(status ?? '')
    .trim()
    .toUpperCase() === 'NOT_DIALED'
    ? 'timeout'
    : 'agent';

/** The same value read back off a stored event row, tolerating old rows. */
export const readPreviewEndReason = (value: unknown): PreviewEndReason => {
  const text = String(value ?? '')
    .trim()
    .toLowerCase();
  return text === 'timeout' || text === 'agent' ? text : '';
};

/** Plain words for a screen. */
export const PREVIEW_END_REASON_WORDS: Record<Exclude<PreviewEndReason, ''>, string> = {
  timeout: 'Returned when the preview time ran out',
  agent: 'Skipped by the agent',
};
