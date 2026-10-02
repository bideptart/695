import { AsyncLocalStorage } from "async_hooks";

export interface SequencedEventMetadata {
  event_key: string;
  event_seq: number;
  fs_event_sequence?: string;
  fs_event_date_timestamp?: string;
  fs_event_name?: string;
}

type EventTask = () => Promise<void> | void;

interface EventQueueItem {
  task: EventTask;
  metadata: SequencedEventMetadata;
  enqueuedAt: number;
  eventType: string;
}

interface EventQueueState {
  queue: EventQueueItem[];
  processing: boolean;
  lastActive: number;
  cleanupTimer?: NodeJS.Timeout;
}

interface EventSequencerOptions {
  enabled: boolean;
  maxQueueSize: number;
  idleTtlMs: number;
  waitWarnMs: number;
  handlerWarnMs: number;
}

const eventMetadataStorage = new AsyncLocalStorage<SequencedEventMetadata>();

const parsePositiveInt = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(String(value || ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const getCurrentEventMetadata = (): SequencedEventMetadata | undefined =>
  eventMetadataStorage.getStore();

export class EventSequencer {
  private readonly queues = new Map<string, EventQueueState>();
  private readonly sequenceByKey = new Map<string, number>();
  private readonly aliasToKey = new Map<string, string>();
  private readonly aliasesByKey = new Map<string, Set<string>>();

  constructor(private readonly options: EventSequencerOptions) {}

  public isEnabled(): boolean {
    return this.options.enabled;
  }

  public enqueue(
    key: string,
    aliases: string[],
    eventType: string,
    baseMetadata: Omit<SequencedEventMetadata, "event_key" | "event_seq">,
    task: EventTask,
  ): void {
    const resolvedKey = this.resolveKey(key, aliases);
    const state = this.getState(resolvedKey);

    if (state.queue.length >= this.options.maxQueueSize) {
      const dropped = state.queue.shift();
      console.warn("EVENT_SEQUENCER dropped oldest event", {
        event_key: resolvedKey,
        dropped_seq: dropped?.metadata.event_seq,
        dropped_type: dropped?.eventType,
        incoming_type: eventType,
        queue_depth: state.queue.length,
        max_queue_size: this.options.maxQueueSize,
      });
    }

    const item: EventQueueItem = {
      task,
      metadata: {
        ...baseMetadata,
        event_key: resolvedKey,
        event_seq: this.nextSequence(resolvedKey),
      },
      enqueuedAt: Date.now(),
      eventType,
    };

    state.queue.push(item);
    state.lastActive = Date.now();

    if (state.queue.length > 1) {
      console.log("EVENT_SEQUENCER queued event", {
        event_key: resolvedKey,
        event_seq: item.metadata.event_seq,
        event_type: eventType,
        queue_depth: state.queue.length,
      });
    }

    this.drain(resolvedKey, state);
  }

  private resolveKey(key: string, aliases: string[]): string {
    const normalized = [key, ...aliases]
      .map((alias) => String(alias || "").trim())
      .filter(Boolean);

    let resolvedKey = normalized[0] || "call:unknown";
    for (const alias of normalized) {
      const existing = this.aliasToKey.get(alias);
      if (existing) {
        resolvedKey = existing;
        break;
      }
    }

    let aliasSet = this.aliasesByKey.get(resolvedKey);
    if (!aliasSet) {
      aliasSet = new Set<string>();
      this.aliasesByKey.set(resolvedKey, aliasSet);
    }

    for (const alias of normalized) {
      this.aliasToKey.set(alias, resolvedKey);
      aliasSet.add(alias);
    }

    return resolvedKey;
  }

  private getState(key: string): EventQueueState {
    let state = this.queues.get(key);
    if (!state) {
      state = {
        queue: [],
        processing: false,
        lastActive: Date.now(),
      };
      this.queues.set(key, state);
    }

    if (state.cleanupTimer) {
      clearTimeout(state.cleanupTimer);
      state.cleanupTimer = undefined;
    }

    return state;
  }

  private nextSequence(key: string): number {
    const next = (this.sequenceByKey.get(key) || 0) + 1;
    this.sequenceByKey.set(key, next);
    return next;
  }

  private drain(key: string, state: EventQueueState): void {
    if (state.processing) {
      return;
    }

    state.processing = true;
    void (async () => {
      while (state.queue.length > 0) {
        const item = state.queue.shift();
        if (!item) {
          continue;
        }

        const startedAt = Date.now();
        const waitMs = startedAt - item.enqueuedAt;
        if (waitMs > this.options.waitWarnMs) {
          console.warn("EVENT_SEQUENCER event waited before processing", {
            event_key: key,
            event_seq: item.metadata.event_seq,
            event_type: item.eventType,
            wait_ms: waitMs,
            queue_depth: state.queue.length,
          });
        }

        try {
          await eventMetadataStorage.run(item.metadata, async () => {
            await item.task();
          });
        } catch (err) {
          console.error("EVENT_SEQUENCER handler error", {
            event_key: key,
            event_seq: item.metadata.event_seq,
            event_type: item.eventType,
            error: err?.message || err,
          });
        } finally {
          const durationMs = Date.now() - startedAt;
          if (durationMs > this.options.handlerWarnMs) {
            console.warn("EVENT_SEQUENCER slow handler", {
              event_key: key,
              event_seq: item.metadata.event_seq,
              event_type: item.eventType,
              duration_ms: durationMs,
            });
          }
          state.lastActive = Date.now();
        }
      }

      state.processing = false;
      this.scheduleCleanup(key, state);
    })();
  }

  private scheduleCleanup(key: string, state: EventQueueState): void {
    state.cleanupTimer = setTimeout(() => {
      if (state.processing || state.queue.length > 0) {
        return;
      }

      const idleMs = Date.now() - state.lastActive;
      if (idleMs < this.options.idleTtlMs) {
        this.scheduleCleanup(key, state);
        return;
      }

      this.queues.delete(key);
      this.sequenceByKey.delete(key);
      const aliases = this.aliasesByKey.get(key);
      if (aliases) {
        for (const alias of aliases) {
          this.aliasToKey.delete(alias);
        }
      }
      this.aliasesByKey.delete(key);
    }, this.options.idleTtlMs);

    state.cleanupTimer.unref?.();
  }
}

export const eventSequencer = new EventSequencer({
  enabled: String(process.env.EVENT_SERIALIZER_ENABLED || "true").toLowerCase() !== "false",
  maxQueueSize: parsePositiveInt(process.env.EVENT_SERIALIZER_MAX_QUEUE_SIZE, 100),
  idleTtlMs: parsePositiveInt(process.env.EVENT_SERIALIZER_IDLE_TTL_MS, 60_000),
  waitWarnMs: parsePositiveInt(process.env.EVENT_SERIALIZER_WAIT_WARN_MS, 500),
  handlerWarnMs: parsePositiveInt(process.env.EVENT_SERIALIZER_HANDLER_WARN_MS, 1000),
});
