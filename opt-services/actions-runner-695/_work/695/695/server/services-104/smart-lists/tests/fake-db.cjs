"use strict";
/* MCM_SMART_LISTS_V1 - a fake tenant database for the tests: the parts of the
 * Mongoose model API contact-api's group code and the helper use, over plain
 * arrays, with Mongo query semantics from `sift` (the matcher Mongoose itself
 * ships). Ids are deterministic (a counter) so two runs of the same scenario
 * give byte-identical results. Model-level updates bump updatedAt (Mongoose
 * timestamps); collection-level (native driver) updates do not.
 */
const path = require("node:path");

function load(appDir) {
    const nm = path.join(appDir, "node_modules");
    const siftMod = require(path.join(nm, "sift"));
    const sift = siftMod.default || siftMod;
    const mongoose = require(path.join(nm, "mongoose"));
    return { sift, mongoose };
}

function makeDb(appDir, { name = "tenant_test" } = {}) {
    const { sift, mongoose } = load(appDir);
    const { ObjectId } = mongoose.Types;
    let counter = 0;
    const newId = () => new ObjectId((++counter).toString(16).padStart(24, "0"));
    const clock = { now: new Date("2026-10-19T12:00:00.000Z") };

    const isOid = (v) => v && typeof v === "object" && v._bsontype === "ObjectId";
    const clone = (v) => {
        if (v === null || typeof v !== "object") return v;
        if (v instanceof Date) return new Date(v.getTime());
        if (isOid(v)) return new ObjectId(String(v));
        if (v instanceof RegExp) return v;
        if (Array.isArray(v)) return v.map(clone);
        const o = {};
        for (const k of Object.keys(v)) o[k] = clone(v[k]);
        return o;
    };
    const same = (a, b) => {
        if (isOid(a) || isOid(b)) return String(a) === String(b);
        if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
        return JSON.stringify(a) === JSON.stringify(b);
    };
    const castIds = (q, key) => {
        if (q === null || typeof q !== "object" || q instanceof Date || q instanceof RegExp || isOid(q)) {
            if ((key === "_id" || key === "groupMeta") && typeof q === "string" && /^[0-9a-f]{24}$/i.test(q)) return new ObjectId(q);
            return q;
        }
        if (Array.isArray(q)) return q.map((x) => castIds(x, key));
        const o = {};
        for (const k of Object.keys(q)) o[k] = castIds(q[k], k.startsWith("$") ? key : k);
        return o;
    };
    const getPath = (doc, p) => p.split(".").reduce((o, k) => (o == null ? undefined : o[k]), doc);
    const setPath = (doc, p, v) => {
        const ks = p.split(".");
        let o = doc;
        for (let i = 0; i < ks.length - 1; i++) { if (o[ks[i]] == null || typeof o[ks[i]] !== "object") o[ks[i]] = {}; o = o[ks[i]]; }
        o[ks[ks.length - 1]] = v;
    };
    const applyUpdate = (doc, update, inserting) => {
        let changed = false;
        const ops = Object.keys(update).some((k) => k.startsWith("$")) ? update : { $set: update };
        for (const [p, v] of Object.entries(ops.$set || {})) { if (!same(getPath(doc, p), v)) { setPath(doc, p, clone(v)); changed = true; } }
        if (inserting) for (const [p, v] of Object.entries(ops.$setOnInsert || {})) { setPath(doc, p, clone(v)); changed = true; }
        for (const [p, v] of Object.entries(ops.$addToSet || {})) {
            let arr = getPath(doc, p);
            if (!Array.isArray(arr)) { arr = []; setPath(doc, p, arr); }
            const vals = v && v.$each ? v.$each : [v];
            for (const x of vals) if (!arr.some((y) => same(y, x))) { arr.push(clone(x)); changed = true; }
        }
        for (const [p, v] of Object.entries(ops.$pull || {})) {
            const arr = getPath(doc, p);
            if (!Array.isArray(arr)) continue;
            const isPattern = v && typeof v === "object" && !isOid(v) && !(v instanceof Date);
            const test = isPattern ? sift(v) : (x) => same(x, v);
            const kept = arr.filter((x) => { try { return !test(x); } catch (e) { return true; } });
            if (kept.length !== arr.length) { setPath(doc, p, kept); changed = true; }
        }
        return changed;
    };

    class Query {
        constructor(run, one) { this.run = run; this.one = one; this._sort = null; this._skip = 0; this._limit = 0; }
        select() { return this; }
        lean() { return this; }
        sort(s) { this._sort = s; return this; }
        skip(n) { this._skip = n; return this; }
        limit(n) { this._limit = n; return this; }
        exec() {
            let rows = this.run();
            if (this._sort) {
                const keys = Object.entries(this._sort);
                rows = rows.slice().sort((a, b) => {
                    for (const [k, dir] of keys) {
                        const x = getPath(a, k), y = getPath(b, k);
                        const xv = x == null ? -Infinity : x instanceof Date ? x.getTime() : x;
                        const yv = y == null ? -Infinity : y instanceof Date ? y.getTime() : y;
                        if (xv < yv) return -dir;
                        if (xv > yv) return dir;
                    }
                    return 0;
                });
            }
            if (this._skip) rows = rows.slice(this._skip);
            if (this._limit) rows = rows.slice(0, this._limit);
            rows = rows.map(clone);
            return Promise.resolve(this.one ? rows[0] || null : rows);
        }
        then(a, b) { return this.exec().then(a, b); }
        catch(b) { return this.exec().catch(b); }
    }

    function makeModel(modelName, { timestamps = true } = {}) {
        const docs = [];
        const match = (filter) => { const t = sift(castIds(filter || {})); return docs.filter((d) => t(d)); };
        const updateMany = (filter, update, bump) => {
            let modifiedCount = 0;
            for (const d of match(filter)) {
                if (applyUpdate(d, castIds(update))) { modifiedCount++; if (bump && timestamps) d.updatedAt = new Date(clock.now); }
            }
            return { matchedCount: match(filter).length, modifiedCount, acknowledged: true };
        };
        const model = {
            modelName, docs,
            insert(doc) { const d = Object.assign({ _id: newId() }, clone(doc)); if (timestamps) { d.createdAt = d.createdAt || new Date(clock.now); d.updatedAt = d.updatedAt || d.createdAt; } docs.push(d); return d; },
            find: (filter) => new Query(() => match(filter), false),
            findOne: (filter) => new Query(() => match(filter).slice(0, 1), true),
            countDocuments: async (filter) => match(filter).length,
            updateMany: async (filter, update) => updateMany(filter, update, true),
            findOneAndUpdate: async (filter, update, opts = {}) => {
                let d = match(filter)[0];
                if (!d) {
                    if (!opts.upsert) return null;
                    const base = {};
                    for (const [k, v] of Object.entries(castIds(filter))) if (!k.startsWith("$") && (v === null || typeof v !== "object" || isOid(v))) base[k] = v;
                    d = model.insert(base);
                    applyUpdate(d, castIds(update), true);
                } else {
                    applyUpdate(d, castIds(update), false);
                    if (timestamps) d.updatedAt = new Date(clock.now);
                }
                return clone(d);
            },
            deleteOne: async (filter) => { const d = match(filter)[0]; if (!d) return { deletedCount: 0 }; docs.splice(docs.indexOf(d), 1); return { deletedCount: 1 }; },
            aggregate: async () => { throw new Error("fake-db: aggregate is not implemented"); },
            collection: {
                updateMany: async (filter, update) => updateMany(filter, update, false),
                updateOne: async (filter, update) => {
                    const d = match(filter)[0];
                    if (!d) return { matchedCount: 0, modifiedCount: 0 };
                    return { matchedCount: 1, modifiedCount: applyUpdate(d, castIds(update)) ? 1 : 0 };
                },
            },
        };
        return model;
    }

    const contact = makeModel("contact");
    const contact_group = makeModel("contact_group");
    const db = { name, models: { contact, contact_group } };
    return { db, contact, contact_group, newId, clock, ObjectId };
}

module.exports = { makeDb };
