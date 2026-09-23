"use strict";
/* Harness stub for dist/models/QueueModel.js.
 *
 * It is a fake Mongo collection, not a fake ANSWER: it stores queue documents
 * in the two shapes the real data uses - `members`/`manager` as arrays and
 * objects carrying `user_uuid`, and the legacy form where they are a JSON
 * string - and it evaluates the guard's `$or` query against them. So the query
 * the patch emits is genuinely exercised, including the legacy-string branch
 * that a hand-written "return these two ids" stub would never reach.
 *
 * Queue ids are 24-hex ObjectIds, because that is what the platform stores.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const state = { docs: [], throws: false };

const matchesOr = (doc, clauses, userUuid) => {
    for (const clause of clauses) {
        if (clause["members.user_uuid"] !== undefined) {
            const members = Array.isArray(doc.members) ? doc.members : [];
            if (members.some((m) => m && m.user_uuid === clause["members.user_uuid"])) return true;
        }
        if (clause["manager.user_uuid"] !== undefined) {
            const manager = doc.manager;
            if (manager && typeof manager === "object" && manager.user_uuid === clause["manager.user_uuid"]) return true;
        }
        if (clause.members && clause.members.$type === "string") {
            if (typeof doc.members === "string" && clause.members.$regex.test(doc.members)) return true;
        }
        if (clause.manager && clause.manager.$type === "string") {
            if (typeof doc.manager === "string" && clause.manager.$regex.test(doc.manager)) return true;
        }
    }
    return false;
};

const QueueModel = {
    /* Test control. */
    __reset(docs) { state.docs = docs || []; state.throws = false; },
    __throwOnNextFind() { state.throws = true; },

    find(query) {
        const chain = {
            select() { return chain; },
            lean() {
                if (state.throws) {
                    state.throws = false;
                    return Promise.reject(new Error("harness: mongo unavailable"));
                }
                const rows = state.docs.filter((doc) => {
                    if (query.company_uuid !== undefined && doc.company_uuid !== query.company_uuid) return false;
                    if (query.type !== undefined && doc.type !== query.type) return false;
                    if (query.$or) return matchesOr(doc, query.$or);
                    return true;
                });
                return Promise.resolve(rows.map((doc) => ({ _id: doc._id })));
            },
        };
        return chain;
    },
};

exports.default = QueueModel;
module.exports = QueueModel;
module.exports.default = QueueModel;
