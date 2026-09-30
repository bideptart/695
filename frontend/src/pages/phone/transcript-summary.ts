const PLACEHOLDER_SUMMARIES = new Set([
  'not enough data!',
  'not enough data',
  'no summary available',
  'no summary available for this call.',
  'no summary is available for this call.',
]);

/** A summary string worth showing. Placeholders written into older transcript files are dropped. */
export const usableTranscriptSummary = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || PLACEHOLDER_SUMMARIES.has(trimmed.toLowerCase())) return '';
  return trimmed;
};

export const dialogueFromTranscript = (data: unknown): string => {
  if (!data || typeof data !== 'object') return '';
  const speakers = Array.isArray((data as { speaker?: unknown }).speaker)
    ? (data as { speaker: unknown[] }).speaker
    : [];

  return speakers
    .map((item) => {
      if (!item || typeof item !== 'object') return '';
      const row = item as { speakerDetails?: { userName?: string }; speaker?: string; text?: string };
      const who = String(row.speakerDetails?.userName || row.speaker || 'Speaker').trim();
      const text = String(row.text || '').trim();
      return text ? `${who}: ${text}` : '';
    })
    .filter(Boolean)
    .join('\n');
};

export const usableSentimentScores = (
  raw: unknown,
): { positive: number; neutral: number; negative: number } | null => {
  if (!raw || typeof raw !== 'object') return null;
  const scores = raw as { positive?: unknown; neutral?: unknown; negative?: unknown };
  const parsed = {
    positive: Number(scores.positive || 0),
    neutral: Number(scores.neutral || 0),
    negative: Number(scores.negative || 0),
  };
  const hasSignal = [parsed.positive, parsed.neutral, parsed.negative].some(
    (score) => Number.isFinite(score) && score > 0,
  );
  return hasSignal ? parsed : null;
};
