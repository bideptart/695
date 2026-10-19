'use strict';
/* A small in-memory MongoDB for the MCM_CAMPAIGN_TEAM_LEADS_V1 tests (grown
 * from the MCM_CAMPAIGN_RULES_V1 one): enough of the mongoose model / native
 * collection surface that campaign-api's dialler, Preview, team, lead, upload
 * and report code and contact-api's upload worker use. Every call is
 * recorded in `calls`. */

let seq = 0;
/* ObjectId-like: 4 bytes of seconds first, so ids sort by creation time as Mongo's do. */
const newId = () => Math.floor(Date.now() / 1000).toString(16).padStart(8, '0') + 'fa4e' + (seq++).toString(16).padStart(12, '0');
const hexId = (v) => {
  const t = v && typeof v === 'object' && typeof v.toHexString === 'function' ? v.toHexString() : typeof v === 'string' ? v : null;
  return t && /^[a-f0-9]{24}$/i.test(t) ? t.toLowerCase() : null;
};
const cmp = (a, b) => {
  const x = hexId(a);
  const y = hexId(b);
  if (x && y) return x < y ? -1 : x > y ? 1 : 0;
  return num(a) - num(b);
};

const isPlain = (v) => v && typeof v === 'object' && !(v instanceof Date) && !(v instanceof RegExp) && !Array.isArray(v) && !(v && v._bsontype);
const str = (v) => (v && typeof v === 'object' && typeof v.toHexString === 'function' ? v.toHexString() : String(v));
const getPath = (doc, p) =>
  p.split('.').reduce((acc, k) => {
    if (acc == null) return undefined;
    if (Array.isArray(acc)) return acc.map((x) => (x == null ? undefined : x[k])).flat();
    return acc[k];
  }, doc);
const eq = (val, x) => {
  if (Array.isArray(val)) return val.some((v) => eq(v, x));
  if (x === null) return val === null || val === undefined;
  if (val === null || val === undefined) return false;
  if (val instanceof Date || x instanceof Date) return +val === +x;
  return str(val) === str(x);
};
const num = (v) => (v instanceof Date ? +v : typeof v === 'string' && !Number.isNaN(Date.parse(v)) && Number.isNaN(Number(v)) ? Date.parse(v) : Number(v));
const re = (cond, opts) => (cond instanceof RegExp ? cond : new RegExp(cond, opts || ''));
const matchVal = (val, cond) => {
  if (cond instanceof RegExp) return val != null && (Array.isArray(val) ? val.some((v) => cond.test(String(v))) : cond.test(String(val)));
  if (isPlain(cond) && Object.keys(cond).some((k) => k.startsWith('$'))) {
    return Object.entries(cond).every(([op, arg]) => {
      if (op === '$in') return arg.some((x) => eq(val, x));
      if (op === '$nin') return !arg.some((x) => eq(val, x));
      if (op === '$ne') return !eq(val, arg);
      if (op === '$eq') return eq(val, arg);
      if (op === '$gt') return val != null && cmp(val, arg) > 0;
      if (op === '$gte') return val != null && cmp(val, arg) >= 0;
      if (op === '$lt') return val != null && cmp(val, arg) < 0;
      if (op === '$lte') return val != null && cmp(val, arg) <= 0;
      if (op === '$exists') return (val !== undefined) === Boolean(arg);
      if (op === '$regex') return val != null && re(arg, cond.$options).test(String(val));
      if (op === '$options') return true;
      if (op === '$not') return !matchVal(val, arg);
      if (op === '$elemMatch') return Array.isArray(val) && val.some((el) => matches(el, arg));
      throw new Error('fake db: unsupported ' + op);
    });
  }
  return eq(val, cond);
};
const matches = (doc, filter = {}) =>
  Object.entries(filter || {}).every(([k, cond]) => {
    if (k === '$or') return cond.some((f) => matches(doc, f));
    if (k === '$and') return cond.every((f) => matches(doc, f));
    if (k === '$nor') return !cond.some((f) => matches(doc, f));
    return matchVal(getPath(doc, k), cond);
  });
const setPath = (doc, p, v) => {
  const keys = p.split('.');
  let o = doc;
  for (let i = 0; i < keys.length - 1; i += 1) {
    if (!isPlain(o[keys[i]])) o[keys[i]] = {};
    o = o[keys[i]];
  }
  o[keys[keys.length - 1]] = v;
};
const clone = (v) => (v === undefined ? undefined : structuredCloneSafe(v));
const structuredCloneSafe = (v) => {
  if (v instanceof Date) return new Date(+v);
  if (v instanceof RegExp) return v;
  if (v && v._bsontype) return v;
  if (Array.isArray(v)) return v.map(structuredCloneSafe);
  if (isPlain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, structuredCloneSafe(x)]));
  return v;
};
const applyUpdate = (doc, update, inserting) => {
  const hasOps = Object.keys(update || {}).some((k) => k.startsWith('$'));
  if (!hasOps) {
    Object.assign(doc, clone(update));
    return;
  }
  for (const [k, v] of Object.entries(update.$set || {})) setPath(doc, k, clone(v));
  if (inserting) for (const [k, v] of Object.entries(update.$setOnInsert || {})) setPath(doc, k, clone(v));
  for (const [k, v] of Object.entries(update.$max || {})) {
    const cur = getPath(doc, k);
    if (cur == null || num(v) > num(cur)) setPath(doc, k, v);
  }
  for (const [k, v] of Object.entries(update.$min || {})) {
    const cur = getPath(doc, k);
    if (cur == null || num(v) < num(cur)) setPath(doc, k, v);
  }
  for (const [k, v] of Object.entries(update.$inc || {})) {
    const cur = Number(getPath(doc, k)) || 0;
    setPath(doc, k, cur + Number(v));
  }
  for (const k of Object.keys(update.$unset || {})) {
    const keys = k.split('.');
    let o = doc;
    for (let i = 0; i < keys.length - 1 && o; i += 1) o = o[keys[i]];
    if (o) delete o[keys[keys.length - 1]];
  }
  for (const [k, v] of Object.entries(update.$push || {})) {
    const cur = getPath(doc, k);
    const arr = Array.isArray(cur) ? cur : [];
    const add = isPlain(v) && v.$each ? v.$each : [v];
    setPath(doc, k, arr.concat(clone(add)));
  }
  for (const [k, v] of Object.entries(update.$pull || {})) {
    const cur = getPath(doc, k);
    if (Array.isArray(cur)) setPath(doc, k, cur.filter((el) => !(isPlain(v) ? isPlain(el) && matches(el, v) : eq(el, v))));
  }
};

class Query {
  constructor(run) {
    this.run = run;
    this.opts = {};
  }
  lean() { this.opts.lean = true; return this; }
  select() { return this; }
  sort(spec) { this.opts.sort = spec; return this; }
  skip(n) { this.opts.skip = n; return this; }
  limit(n) { this.opts.limit = n; return this; }
  exec() { return Promise.resolve().then(() => this.run(this.opts)); }
  toArray() { return this.exec(); }
  then(a, b) { return this.exec().then(a, b); }
  catch(b) { return this.exec().catch(b); }
}

const sortDocs = (list, spec) => {
  if (!spec) return list;
  const entries = Object.entries(spec);
  return list.slice().sort((a, b) => {
    for (const [k, dir] of entries) {
      const x = getPath(a, k);
      const y = getPath(b, k);
      if (x == null && y == null) continue;
      if (x == null) return -1 * dir;
      if (y == null) return 1 * dir;
      const d = num(x) - num(y);
      if (d) return d * dir;
    }
    return 0;
  });
};

class Coll {
  constructor(name, docs = []) {
    this.name = name;
    /* mongoose's Model.collection.name: the fake keeps the model name as the collection name */
    this.collection = { name };
    this.docs = docs;
    this.calls = [];
    this.fail = {};
  }
  rec(op, ...args) {
    this.calls.push({ op, args: clone(args) });
    if (this.fail[op]) throw this.fail[op];
  }
  _find(filter, opts) {
    let out = this.docs.filter((d) => matches(d, filter));
    out = sortDocs(out, opts.sort);
    if (opts.skip) out = out.slice(opts.skip);
    if (opts.limit) out = out.slice(0, opts.limit);
    return out.map(clone);
  }
  find(filter = {}, second = null) {
    this.rec('find', filter);
    /* the native driver's { projection: { field: 0 } } (exclusions only) */
    const drop = second && second.projection ? Object.keys(second.projection).filter((k) => second.projection[k] === 0) : [];
    return new Query((opts) => this._find(filter, opts).map((d) => { drop.forEach((k) => delete d[k]); return d; }));
  }
  findOne(filter = {}) {
    this.rec('findOne', filter);
    return new Query((opts) => this._find(filter, { ...opts, limit: 1 })[0] || null);
  }
  findById(id) {
    return this.findOne({ _id: id });
  }
  async exists(filter) {
    this.rec('exists', filter);
    const hit = this.docs.find((d) => matches(d, filter));
    return hit ? { _id: hit._id } : null;
  }
  async countDocuments(filter = {}) {
    this.rec('countDocuments', filter);
    return this.docs.filter((d) => matches(d, filter)).length;
  }
  uniqueCheck(doc) {
    if (!this.unique) return;
    const clash = this.docs.find((d) => this.unique.every((k) => eq(getPath(d, k), getPath(doc, k)) || (getPath(d, k) == null && getPath(doc, k) == null)));
    if (clash) {
      const e = new Error('E11000 duplicate key');
      e.code = 11000;
      throw e;
    }
  }
  async create(doc) {
    this.rec('create', doc);
    this.uniqueCheck(doc);
    const fresh = { _id: newId(), createdAt: new Date(), updatedAt: new Date(), ...clone(doc) };
    this.docs.push(fresh);
    return clone(fresh);
  }
  async insertOne(doc) {
    this.rec('insertOne', doc);
    const fresh = { _id: newId(), ...clone(doc) };
    this.docs.push(fresh);
    return { insertedId: fresh._id };
  }
  async updateOne(filter, update, opts = {}) {
    this.rec('updateOne', filter, update, opts);
    const doc = this.docs.find((d) => matches(d, filter));
    if (doc) {
      applyUpdate(doc, update, false);
      return { matchedCount: 1, modifiedCount: 1 };
    }
    if (opts.upsert) {
      const fresh = { _id: newId() };
      for (const [k, v] of Object.entries(filter)) if (!k.startsWith('$') && !isPlain(v)) setPath(fresh, k, v);
      applyUpdate(fresh, update, true);
      this.uniqueCheck(fresh);
      this.docs.push(fresh);
      return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1, upsertedId: fresh._id };
    }
    return { matchedCount: 0, modifiedCount: 0 };
  }
  async updateMany(filter, update, opts = {}) {
    this.rec('updateMany', filter, update, opts);
    const hits = this.docs.filter((d) => matches(d, filter));
    hits.forEach((d) => applyUpdate(d, update, false));
    return { matchedCount: hits.length, modifiedCount: hits.length };
  }
  async findOneAndUpdate(filter, update, opts = {}) {
    this.rec('findOneAndUpdate', filter, update, opts);
    let doc = this.docs.find((d) => matches(d, filter));
    if (!doc && opts.upsert) {
      doc = { _id: newId() };
      for (const [k, v] of Object.entries(filter)) if (!k.startsWith('$') && !isPlain(v)) setPath(doc, k, v);
      applyUpdate(doc, update, true);
      this.docs.push(doc);
      return clone(doc);
    }
    if (doc) applyUpdate(doc, update, false);
    return doc ? clone(doc) : null;
  }
  async findOneAndDelete(filter) {
    this.rec('findOneAndDelete', filter);
    const i = this.docs.findIndex((d) => matches(d, filter));
    if (i < 0) return null;
    return this.docs.splice(i, 1)[0];
  }
  async insertMany(docs) {
    this.rec('insertMany', docs);
    if (this.fail.insertMany) throw this.fail.insertMany;
    const out = (docs || []).map((doc) => ({ _id: newId(), createdAt: new Date(), updatedAt: new Date(), ...clone(doc) }));
    out.forEach((d) => this.docs.push(d));
    return out.map(clone);
  }
  async deleteMany(filter) {
    this.rec('deleteMany', filter);
    const before = this.docs.length;
    this.docs = this.docs.filter((d) => !matches(d, filter));
    return { deletedCount: before - this.docs.length };
  }
  async createIndex(spec, opts) {
    this.rec('createIndex', spec, opts);
    this.indexes = (this.indexes || []).concat([{ spec, opts }]);
    return (opts && opts.name) || 'idx';
  }
  async distinct(field, filter = {}) {
    this.rec('distinct', field, filter);
    return Array.from(new Set(this.docs.filter((d) => matches(d, filter)).map((d) => getPath(d, field))));
  }
  async deleteOne(filter) {
    this.rec('deleteOne', filter);
    const i = this.docs.findIndex((d) => matches(d, filter));
    if (i >= 0) this.docs.splice(i, 1);
    return { deletedCount: i >= 0 ? 1 : 0 };
  }
  async bulkWrite(ops) {
    this.rec('bulkWrite', ops);
    let upsertedCount = 0;
    for (const op of ops) {
      const r = await this.updateOne(op.updateOne.filter, op.updateOne.update, { upsert: op.updateOne.upsert });
      upsertedCount += r.upsertedCount || 0;
    }
    return { upsertedCount };
  }
  /* The pipeline is recorded; only its $match (and a plain $limit) is run.
     A $facet pipeline answers in the list shape { rows, total }. */
  async aggregate(pipeline) {
    this.rec('aggregate', pipeline);
    const m = pipeline.find((s) => s.$match);
    let rows = this.docs.filter((d) => matches(d, m ? m.$match : {}));
    if (pipeline.some((s) => s.$facet)) return [{ rows: rows.map(clone), total: rows.length }];
    const lim = pipeline.find((s) => s.$limit);
    if (lim) rows = rows.slice(0, lim.$limit);
    rows = rows.map(clone);
    const lookup = pipeline.find((s) => s.$lookup);
    if (lookup && this.db) {
      const { from, localField, foreignField, as } = lookup.$lookup;
      const other = this.db.collection(from);
      rows.forEach((r) => { r[as] = other.docs.filter((d) => eq(getPath(d, foreignField), getPath(r, localField))).map(clone); });
    }
    return rows;
  }
}

/** A database: `models.<name>` and native `db.collection(name)`, sharing collections. */
const makeDb = (names = []) => {
  const colls = {};
  const coll = (n) => (colls[n] = colls[n] || new Coll(n));
  names.forEach(coll);
  const conn = {
    colls,
    collection: coll,
    db: { collection: coll },
    models: new Proxy({}, { get: (_, n) => (typeof n === 'string' ? coll(n) : undefined) }),
  };
  /* a model's .db is its connection (mongoose Model.db) */
  Object.values(colls).forEach((c) => { c.db = conn; });
  const origColl = coll;
  conn.collection = (n) => { const c = origColl(n); c.db = conn; return c; };
  conn.db.collection = conn.collection;
  conn.models = new Proxy({}, { get: (_, n) => (typeof n === 'string' ? conn.collection(n) : undefined) });
  return conn;
};

module.exports = { Coll, makeDb, matches, newId, Query };
