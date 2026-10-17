import { useCallback, useSyncExternalStore } from 'react';
import { useUser } from '@/hooks/use-user';
import {
  effectiveMode,
  lockedModeOf,
  readModeMemory,
  rememberMode,
  type FlagState,
  type InboundMode,
  type ModeMemory,
} from '@/lib/campaign-inbound-mode';

/* The browser side of src/lib/campaign-inbound-mode.ts: the agent's choices
   (per person, in this browser) and where the server's Protected flag stands.
   One small store so the Join window, the call screen's badge and the keeper
   that talks to the server all read the same thing. */

const STORAGE_PREFIX = 'mcm.campaignInboundMode.v1.';

type Snapshot = { memory: ModeMemory; flag: FlagState };

const EMPTY: Snapshot = { memory: {}, flag: 'idle' };
const listeners = new Set<() => void>();
const cache = new Map<string, Snapshot>();
let flagState: FlagState = 'idle';

const keyFor = (userUuid: string) => `${STORAGE_PREFIX}${userUuid}`;

const readStorage = (userUuid: string): ModeMemory => {
  try {
    return readModeMemory(window.localStorage.getItem(keyFor(userUuid)));
  } catch {
    return {};
  }
};

const notify = () => listeners.forEach((listener) => listener());

const snapshotFor = (userUuid: string): Snapshot => {
  const held = cache.get(userUuid);
  if (held && held.flag === flagState) return held;
  const next = { memory: held?.memory ?? readStorage(userUuid), flag: flagState };
  cache.set(userUuid, next);
  return next;
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  /* Another window of the same login chose a mode: read it again. */
  const onStorage = (event: StorageEvent) => {
    if (!event.key || !event.key.startsWith(STORAGE_PREFIX)) return;
    cache.clear();
    notify();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
};

/** Records the agent's choice for a campaign (and as their next default). */
export const chooseInboundMode = (userUuid: string, campaignId: string, mode: InboundMode) => {
  if (!userUuid) return;
  const memory = rememberMode(snapshotFor(userUuid).memory, campaignId, mode);
  try {
    window.localStorage.setItem(keyFor(userUuid), JSON.stringify(memory));
  } catch {
    /* Private window: the choice still holds for this page's life. */
  }
  cache.set(userUuid, { memory, flag: flagState });
  notify();
};

/** Set by the keeper after each write to the server. */
export const setProtectedFlagState = (next: FlagState) => {
  if (next === flagState) return;
  flagState = next;
  notify();
};

export const useInboundModeMemory = (): { userUuid: string; memory: ModeMemory; flag: FlagState } => {
  const { user } = useUser();
  const userUuid = String(user?.uuid || '').trim();
  const snapshot = useSyncExternalStore(
    subscribe,
    () => (userUuid ? snapshotFor(userUuid) : EMPTY),
    () => EMPTY,
  );
  return { userUuid, memory: snapshot.memory, flag: snapshot.flag };
};

/** The mode a campaign session runs in, whether an admin fixed it, the state
    of the server flag, and a way for the agent to change it. */
export const useCampaignInboundMode = (campaign: unknown) => {
  const { userUuid, memory, flag } = useInboundModeMemory();
  const mode = effectiveMode(campaign, memory);
  const locked = lockedModeOf(campaign);
  const campaignId = String((campaign as any)?._id || '').trim();
  const choose = useCallback(
    (next: InboundMode) => {
      if (locked || !campaignId) return;
      chooseInboundMode(userUuid, campaignId, next);
    },
    [campaignId, locked, userUuid],
  );
  return { mode, locked, flag, choose };
};
