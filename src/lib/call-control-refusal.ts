/**
 * One server refusal, two event names, one message on the screen.
 *
 * socket-api answers a refused call-control action through the emitter's
 * acknowledgement callback when one was supplied, and otherwise emits
 * `call-control-refused` to the requesting socket — plus, for the two hang-up
 * events, the older `call-hangup-refused` carrying the same body. A listener
 * that covers both names therefore sees a refused hang-up TWICE and must show
 * it once. `error` is a plain-English sentence written by the server, so the
 * screen repeats it word for word and never paraphrases it.
 *
 * Nothing here waits for anything. Today's server sends neither event and calls
 * no acknowledgement, so with no refusal every flow behaves exactly as before.
 */

export const CALL_CONTROL_REFUSAL_EVENTS = [
  'call-control-refused',
  'call-hangup-refused',
] as const;

/** Used only when the server sent no sentence of its own. */
export const CALL_CONTROL_REFUSAL_FALLBACK = "You can't do that on this call.";

/** The two names arrive back to back, so one window covers the pair. */
export const CALL_CONTROL_REFUSAL_DEDUPE_MS = 5_000;

/** An optimistic change older than this is no longer rolled back by a refusal. */
export const CALL_CONTROL_ROLLBACK_TTL_MS = 60_000;

export type CallControlRefusal = {
  status: number | null;
  event: string;
  error: string;
  targetUuid: string;
};

export type PendingCallControlAction = {
  /** The event that was emitted, as the server names it back. */
  event: string;
  /** Every identifier the server could name for this action. */
  targets: string[];
  rollback: () => void;
};

type RegisteredAction = PendingCallControlAction & { registeredAt: number };

const asTrimmedString = (value: unknown): string => String(value ?? '').trim();

const normalizeTarget = (value: unknown): string => asTrimmedString(value).toLowerCase();

/** Reads the refusal body, or null when it is not one. */
export const normalizeRefusal = (raw: unknown): CallControlRefusal | null => {
  if (!raw || typeof raw !== 'object') return null;
  const body = raw as Record<string, unknown>;
  const event = asTrimmedString(body.event);
  if (!event) return null;
  const rawStatus = Number(body.status);
  return {
    status: Number.isFinite(rawStatus) ? rawStatus : null,
    event,
    error: asTrimmedString(body.error),
    targetUuid: asTrimmedString(body.target_uuid ?? (body as any).targetUuid),
  };
};

/** The server's own sentence, and only then a neutral one. */
export const refusalMessage = (refusal: CallControlRefusal | null): string =>
  refusal?.error || CALL_CONTROL_REFUSAL_FALLBACK;

/** Same refusal, whichever of the two names carried it. */
export const refusalKey = (refusal: CallControlRefusal): string =>
  [refusal.event, normalizeTarget(refusal.targetUuid), refusal.error].join('|');

/** Shows the pair of names once. Deterministic, so a test can drive the clock. */
export const createRefusalDedupe = (windowMs: number = CALL_CONTROL_REFUSAL_DEDUPE_MS) => {
  const seen = new Map<string, number>();
  return (refusal: CallControlRefusal, now: number): boolean => {
    for (const [key, at] of seen) {
      if (now - at >= windowMs) seen.delete(key);
    }
    const key = refusalKey(refusal);
    const lastShownAt = seen.get(key);
    // the copy under the other name must not push the window along
    if (lastShownAt !== undefined && now - lastShownAt < windowMs) return false;
    seen.set(key, now);
    return true;
  };
};

/**
 * Which optimistic changes this refusal contradicts.
 *
 * A named target must match one the caller registered — a refusal is never
 * guessed onto another call. With no target named, a single candidate of that
 * event is rolled back and an ambiguous set is left alone.
 */
export const selectRefusedActions = <T extends RegisteredAction>(
  pending: T[],
  refusal: CallControlRefusal,
  now: number,
): T[] => {
  const live = pending.filter(
    (action) =>
      action.event === refusal.event && now - action.registeredAt <= CALL_CONTROL_ROLLBACK_TTL_MS,
  );
  const target = normalizeTarget(refusal.targetUuid);
  if (!target) return live.length === 1 ? live : [];
  return live.filter((action) => action.targets.some((one) => normalizeTarget(one) === target));
};

const registered: RegisteredAction[] = [];

/** Remembers an optimistic change so a refusal can undo it. Returns a forget. */
export const registerCallControlRollback = (
  action: PendingCallControlAction,
  now: number = Date.now(),
): (() => void) => {
  const entry: RegisteredAction = { ...action, registeredAt: now };
  for (let index = registered.length - 1; index >= 0; index -= 1) {
    if (now - registered[index].registeredAt > CALL_CONTROL_ROLLBACK_TTL_MS) {
      registered.splice(index, 1);
    }
  }
  registered.push(entry);
  return () => {
    const index = registered.indexOf(entry);
    if (index >= 0) registered.splice(index, 1);
  };
};

/** Undoes what this refusal contradicts. Returns how many changes were undone. */
export const runCallControlRollbacks = (
  refusal: CallControlRefusal,
  now: number = Date.now(),
): number => {
  const refused = selectRefusedActions(registered, refusal, now);
  for (const action of refused) {
    const index = registered.indexOf(action);
    if (index >= 0) registered.splice(index, 1);
    try {
      action.rollback();
    } catch {
      /* a screen that has gone cannot be rolled back, and must not stop the rest */
    }
  }
  return refused.length;
};

/** Test-only: the registry is module state, so a suite can start clean. */
export const resetCallControlRollbacks = () => {
  registered.length = 0;
};
