// Where the AI usage figures come from (pack W3.1, section 7).
//
// The real source is MongoDB's livekit_agent_daily_analytics, which already
// carries per company, per agent, per channel, per day: total_sessions,
// total_duration_seconds, total_tokens and total_cost_usd. Measured on
// 104.194.8.181 on 21 September 2026, read-only: 38 documents, and
// total_tokens is ONE number with no input/output split. Every figure this
// lane recomputes says so.
//
// The reader is an interface so the recomputation can be proved by hand
// against a fixture, without a database, and without this repository holding
// anybody's MongoDB credentials.

import { readFileSync } from 'node:fs';

export interface AiDailyUsage {
  company_uuid: string;
  agent_id: string;
  agent_name: string | null;
  channel: string;
  /** YYYY-MM-DD, as the documents store it. */
  date: string;
  total_tokens: number;
  total_sessions: number;
  total_duration_seconds: number;
  /** What the vendor reported. Null when the document carries nothing. */
  total_cost_usd: number | null;
}

export interface AiUsageQuery {
  companyUuid?: string | null;
  /** Inclusive, YYYY-MM-DD. */
  from: string;
  to: string;
}

export interface AiUsageSource {
  readonly name: string;
  read(query: AiUsageQuery): Promise<AiDailyUsage[]>;
  close(): Promise<void>;
}

/** Turns one raw document into the shape above, tolerating what a document may be missing. */
export function toDailyUsage(doc: Record<string, unknown>): AiDailyUsage | null {
  const companyUuid = typeof doc['company_uuid'] === 'string' ? doc['company_uuid'] : null;
  const rawDate = doc['date'];
  const date =
    typeof rawDate === 'string'
      ? rawDate.slice(0, 10)
      : rawDate instanceof Date
        ? rawDate.toISOString().slice(0, 10)
        : null;
  if (companyUuid === null || date === null || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const num = (key: string): number => {
    const value = doc[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  };
  const cost = doc['total_cost_usd'];
  return {
    company_uuid: companyUuid,
    agent_id: typeof doc['agent_id'] === 'string' ? doc['agent_id'] : '',
    agent_name: typeof doc['agent_name'] === 'string' ? doc['agent_name'] : null,
    channel: typeof doc['channel'] === 'string' ? doc['channel'] : '',
    date,
    total_tokens: num('total_tokens'),
    total_sessions: num('total_sessions'),
    total_duration_seconds: num('total_duration_seconds'),
    total_cost_usd: typeof cost === 'number' && Number.isFinite(cost) ? cost : null,
  };
}

/** The test double. Documents in, rows out, no database anywhere near it. */
export class FixtureAiUsageSource implements AiUsageSource {
  readonly name = 'fixture';
  private readonly documents: Record<string, unknown>[];

  constructor(documents: readonly Record<string, unknown>[]) {
    this.documents = [...documents];
  }

  static fromFile(path: string): FixtureAiUsageSource {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!Array.isArray(parsed)) throw new Error(`${path} must hold a JSON array of documents`);
    return new FixtureAiUsageSource(parsed as Record<string, unknown>[]);
  }

  async read(query: AiUsageQuery): Promise<AiDailyUsage[]> {
    const out: AiDailyUsage[] = [];
    for (const doc of this.documents) {
      const row = toDailyUsage(doc);
      if (row === null) continue;
      if (query.companyUuid && row.company_uuid !== query.companyUuid) continue;
      if (row.date < query.from || row.date > query.to) continue;
      out.push(row);
    }
    return out.sort((a, b) => (a.date === b.date ? a.agent_id.localeCompare(b.agent_id) : a.date.localeCompare(b.date)));
  }

  async close(): Promise<void> {
    // nothing to close
  }
}

/** A source that says plainly that it has nothing, rather than returning an empty truth. */
export class UnconfiguredAiUsageSource implements AiUsageSource {
  readonly name = 'unconfigured';

  async read(): Promise<AiDailyUsage[]> {
    throw new Error(
      'No AI usage source is configured. Set PA6_AI_SOURCE=mongo with PA6_AI_MONGO_URL and PA6_AI_MONGO_DB, or PA6_AI_SOURCE=fixture with PA6_AI_FIXTURE_FILE. An empty answer would look like "no usage", which is not the same thing.',
    );
  }

  async close(): Promise<void> {
    // nothing to close
  }
}

// The small part of the MongoDB driver this adapter uses, described here so the
// package is not a compile-time dependency of a service that may never use it.
interface MongoCursorLike {
  toArray(): Promise<Record<string, unknown>[]>;
}
interface MongoCollectionLike {
  find(filter: Record<string, unknown>, options?: Record<string, unknown>): MongoCursorLike;
}
interface MongoDbLike {
  collection(name: string): MongoCollectionLike;
}
interface MongoClientLike {
  connect(): Promise<unknown>;
  db(name: string): MongoDbLike;
  close(): Promise<void>;
}
interface MongoModuleLike {
  MongoClient: new (url: string, options?: Record<string, unknown>) => MongoClientLike;
}

export const AI_COLLECTION = 'livekit_agent_daily_analytics';

/**
 * The real adapter. It loads the MongoDB driver at run time: platform-api does
 * not depend on it, so a deployment that never turns this on never installs it.
 * It only ever reads.
 */
export class MongoAiUsageSource implements AiUsageSource {
  readonly name = 'mongo';
  private client: MongoClientLike | null = null;

  constructor(
    private readonly url: string,
    private readonly database: string,
    private readonly collection: string = AI_COLLECTION,
  ) {}

  private async connected(): Promise<MongoClientLike> {
    if (this.client !== null) return this.client;
    const moduleName = 'mongodb';
    let driver: MongoModuleLike;
    try {
      driver = await (import(moduleName) as Promise<MongoModuleLike>);
    } catch {
      throw new Error(
        'The mongodb driver is not installed. platform-api does not depend on it: run "npm install mongodb" on the host before setting PA6_AI_SOURCE=mongo.',
      );
    }
    const client = new driver.MongoClient(this.url, { readPreference: 'secondaryPreferred' });
    await client.connect();
    this.client = client;
    return client;
  }

  async read(query: AiUsageQuery): Promise<AiDailyUsage[]> {
    const client = await this.connected();
    const filter: Record<string, unknown> = { date: { $gte: query.from, $lte: query.to } };
    if (query.companyUuid) filter['company_uuid'] = query.companyUuid;
    const docs = await client.db(this.database).collection(this.collection).find(filter).toArray();
    const out: AiDailyUsage[] = [];
    for (const doc of docs) {
      const row = toDailyUsage(doc);
      if (row !== null) out.push(row);
    }
    return out;
  }

  async close(): Promise<void> {
    if (this.client !== null) {
      await this.client.close();
      this.client = null;
    }
  }
}

/** Chosen by environment, and unconfigured unless somebody chose. */
export function aiUsageSourceFromEnv(): AiUsageSource {
  const kind = (process.env['PA6_AI_SOURCE'] ?? '').trim().toLowerCase();
  if (kind === 'mongo') {
    const url = (process.env['PA6_AI_MONGO_URL'] ?? '').trim();
    const database = (process.env['PA6_AI_MONGO_DB'] ?? '').trim();
    if (url.length === 0 || database.length === 0) {
      throw new Error('PA6_AI_SOURCE=mongo needs PA6_AI_MONGO_URL and PA6_AI_MONGO_DB.');
    }
    return new MongoAiUsageSource(url, database, (process.env['PA6_AI_COLLECTION'] ?? AI_COLLECTION).trim());
  }
  if (kind === 'fixture') {
    const path = (process.env['PA6_AI_FIXTURE_FILE'] ?? '').trim();
    if (path.length === 0) throw new Error('PA6_AI_SOURCE=fixture needs PA6_AI_FIXTURE_FILE.');
    return FixtureAiUsageSource.fromFile(path);
  }
  return new UnconfiguredAiUsageSource();
}

let override: AiUsageSource | null = null;

/** The tests stand their double in here. Production never calls it. */
export function setAiUsageSource(source: AiUsageSource | null): void {
  override = source;
}

export function aiUsageSource(): AiUsageSource {
  return override ?? aiUsageSourceFromEnv();
}
