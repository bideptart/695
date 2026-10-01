{
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.CallScriptRepository = void 0;
const DatabaseManager_1 = __importDefault(__webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts"));
const HttpException_1 = __webpack_require__(/*! @/utils/HttpException */ "./src/utils/HttpException.ts");
const mongoose_1 = __importStar(__webpack_require__(/*! mongoose */ "mongoose"));
const BaseTenantRepository_1 = __webpack_require__(/*! ./BaseTenantRepository */ "./src/repositories/BaseTenantRepository.ts");
/* helpers/CallScriptPages (tsc output, inlined: the bundle has no module for it) */
const CallScriptPages_1 = (() => {
    const exports = {};
/* Call script pages, branches and publish state: the pure rules.
 *
 * A script used to be one body of rich text read top to bottom. It is now an
 * ordered list of pages. Each page has a title, the same rich-text body as
 * before, an optional row of choices the agent picks from at the bottom of
 * the page ("Interested" / "Not interested"), and rules that say where a
 * choice - or the disposition the agent has picked so far - sends the call
 * next. With no matching rule the call goes to the following page in order.
 *
 * Nothing here touches a database. The web app carries an identical copy
 * (src/lib/script-pages.ts) so the editor's checks, the agent's Next button
 * and the server's validation cannot drift apart; the tests on each side run
 * the same cases.
 *
 * Backward compatibility: a script saved before pages existed has `script`
 * (one body) and no `pages`. `pagesOf` turns that into a single page, and
 * `firstPageBody` keeps `script` equal to page one when pages are saved, so
 * anything still reading `script` sees the opening page. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.nextPageId = exports.firstPageBody = exports.pagesOf = exports.scriptPageProblems = exports.bodyHasText = exports.normalizeScriptPages = exports.isPublished = exports.MAX_RULES = exports.MAX_CHOICES = exports.MAX_PAGES = exports.SCRIPT_STATUSES = void 0;
exports.SCRIPT_STATUSES = ['draft', 'published'];
exports.MAX_PAGES = 30;
exports.MAX_CHOICES = 8;
exports.MAX_RULES = 24;
/* A row with no status was saved before drafts existed; it is published. */
const isPublished = (row) => String(row?.status ?? 'published').trim().toLowerCase() !== 'draft';
exports.isPublished = isPublished;
const cleanText = (value, max) => String(value ?? '').trim().slice(0, max);
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
/* Whatever the client sent, as well-formed pages. Unknown keys are dropped,
   blank choices and half-written rules are dropped, ids are filled in. */
const normalizeScriptPages = (pages) => {
    if (!Array.isArray(pages))
        return [];
    return pages
        .filter((page) => page && typeof page === 'object')
        .map((page, index) => ({
        id: cleanText(page.id, 64) || `p${index + 1}`,
        title: cleanText(page.title, 80),
        body: Array.isArray(page.body) ? page.body : [],
        choices: Array.isArray(page.choices)
            ? page.choices.map((choice) => cleanText(choice, 60)).filter(Boolean)
            : [],
        rules: Array.isArray(page.rules)
            ? page.rules
                .filter((rule) => rule && typeof rule === 'object')
                .map((rule) => ({
                on: String(rule.on ?? '').trim().toLowerCase() === 'disposition' ? 'disposition' : 'choice',
                value: cleanText(rule.value, 80),
                page: cleanText(rule.page, 64),
            }))
                .filter((rule) => rule.value && rule.page)
            : [],
    }));
};
exports.normalizeScriptPages = normalizeScriptPages;
/* True when the rich-text nodes carry any non-blank text. */
const bodyHasText = (nodes) => {
    const walk = (node) => {
        if (Array.isArray(node))
            return node.some(walk);
        if (!node || typeof node !== 'object')
            return false;
        if (typeof node.text === 'string' && node.text.trim().length > 0)
            return true;
        return Array.isArray(node.children) ? node.children.some(walk) : false;
    };
    return walk(nodes);
};
exports.bodyHasText = bodyHasText;
/* Everything wrong with a set of pages, in plain words, or nothing. */
const scriptPageProblems = (pages) => {
    const problems = [];
    if (pages.length > exports.MAX_PAGES)
        problems.push(`A script can have at most ${exports.MAX_PAGES} pages.`);
    const seenIds = new Set();
    pages.forEach((page, index) => {
        const label = page.title || `Page ${index + 1}`;
        if (seenIds.has(page.id))
            problems.push(`Two pages share the id "${page.id}".`);
        seenIds.add(page.id);
        if (!(0, exports.bodyHasText)(page.body))
            problems.push(`"${label}" has no text.`);
        if (page.choices.length > exports.MAX_CHOICES)
            problems.push(`"${label}" offers more than ${exports.MAX_CHOICES} choices.`);
        if (page.rules.length > exports.MAX_RULES)
            problems.push(`"${label}" has more than ${exports.MAX_RULES} rules.`);
        const seenChoices = [];
        page.choices.forEach((choice) => {
            if (seenChoices.some((seen) => same(seen, choice)))
                problems.push(`"${label}" offers "${choice}" twice.`);
            seenChoices.push(choice);
        });
        page.rules.forEach((rule) => {
            if (!pages.some((candidate) => candidate.id === rule.page)) {
                problems.push(`"${label}" sends "${rule.value}" to a page that does not exist.`);
            }
            else if (rule.page === page.id) {
                problems.push(`"${label}" sends "${rule.value}" back to itself.`);
            }
            if (rule.on === 'choice' && !page.choices.some((choice) => same(choice, rule.value))) {
                problems.push(`"${label}" has a rule for a choice it does not offer: "${rule.value}".`);
            }
        });
    });
    return problems;
};
exports.scriptPageProblems = scriptPageProblems;
/* The pages of a stored script, old shape or new. One body becomes one page. */
const pagesOf = (row) => {
    const pages = (0, exports.normalizeScriptPages)(row?.pages);
    if (pages.length)
        return pages;
    const body = Array.isArray(row?.script) ? row?.script : [];
    return [{ id: 'p1', title: '', body, choices: [], rules: [] }];
};
exports.pagesOf = pagesOf;
/* What `script` should hold when pages are saved: the opening page, so the
   old readers keep working. */
const firstPageBody = (pages, fallback) => pages.length ? pages[0].body : fallback;
exports.firstPageBody = firstPageBody;
/* Where Next goes from a page, given what the agent has picked. A choice on
   this page wins, then the disposition, then the following page in order;
   null means the script has ended. */
const nextPageId = (pages, currentId, picked = {}) => {
    const index = pages.findIndex((page) => page.id === currentId);
    if (index < 0)
        return pages[0]?.id ?? null;
    const page = pages[index];
    const choice = String(picked.choice ?? '').trim();
    if (choice) {
        const rule = page.rules.find((candidate) => candidate.on === 'choice' && same(candidate.value, choice));
        if (rule)
            return rule.page;
    }
    const disposition = String(picked.disposition ?? '').trim();
    if (disposition) {
        const rule = page.rules.find((candidate) => candidate.on === 'disposition' && same(candidate.value, disposition));
        if (rule)
            return rule.page;
    }
    return pages[index + 1]?.id ?? null;
};
exports.nextPageId = nextPageId;

    return exports;
})();
/* helpers/ScriptAnswersReport (tsc output, inlined: the bundle has no module for it) */
const ScriptAnswersReport_1 = (() => {
    const exports = {};
/* Script answers report: what agents recorded against a script's questions.
 *
 * A call script can carry question blocks - {type: 'input', kind: checkbox |
 * dropdown | number | text, key, label, options?} - anywhere in its body or
 * in any of its pages. The answers an agent gives are saved with the call's
 * notes/disposition row as `script_answers: {key: value}` (helpers/
 * ScriptAnswers.ts). This file turns a script and the rows of calls that used
 * it into one report: per question, how many answered and what they said -
 * counts per choice for a checkbox or a dropdown, min / average / max for a
 * number, the latest written answers for free text - plus how many calls
 * carried an answer at all.
 *
 * Pure functions, no I/O: the repository fetches the rows, this file counts
 * them, and the tests run on the exact text that ships in the bundle. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.aggregateScriptAnswers = exports.rowHasAnswer = exports.usableAnswer = exports.scriptQuestionsIn = exports.questionFromNode = exports.MAX_TEXT_SAMPLES = exports.DEFAULT_TEXT_SAMPLES = void 0;
const QUESTION_KINDS = ['checkbox', 'dropdown', 'number', 'text'];
const KEY_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
exports.DEFAULT_TEXT_SAMPLES = 20;
exports.MAX_TEXT_SAMPLES = 100;
const round1 = (value) => Math.round(value * 10) / 10;
const round2 = (value) => Math.round(value * 100) / 100;
const share = (part, whole) => (whole > 0 ? round1((part / whole) * 100) : null);
/* "interested_in_upgrade" -> "Interested in upgrade", for a question that
   has no label of its own. */
const readable = (key) => key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const cleanOptions = (raw) => {
    const seen = new Set();
    const out = [];
    (Array.isArray(raw) ? raw : []).forEach((option) => {
        const text = String(option ?? '').trim();
        if (!text || seen.has(text))
            return;
        seen.add(text);
        out.push(text);
    });
    return out;
};
/* A stored node as a question, or null when it cannot be one: an unknown
   kind, a key that is not a key, a dropdown with nothing to choose from. */
const questionFromNode = (raw) => {
    if (!raw || typeof raw !== 'object')
        return null;
    const node = raw;
    if (node.type !== 'input')
        return null;
    const kind = String(node.kind ?? '');
    if (!QUESTION_KINDS.includes(kind))
        return null;
    const key = String(node.key ?? '').trim();
    if (!KEY_PATTERN.test(key))
        return null;
    const label = String(node.label ?? '').trim() || readable(key);
    const options = cleanOptions(node.options);
    if (kind === 'dropdown' && options.length === 0)
        return null;
    return { kind, key, label, ...(kind === 'dropdown' ? { options } : {}) };
};
exports.questionFromNode = questionFromNode;
/* Every question a script asks, in reading order, one per key, wherever it
   sits: the flat body, a page's body, a list's children. Every array-valued
   property is walked, so the old one-body shape and the paged shape read
   the same. A key used twice keeps its first definition. */
const scriptQuestionsIn = (nodes) => {
    const out = [];
    const seenKeys = new Set();
    const seenNodes = new Set();
    const walk = (node) => {
        if (Array.isArray(node)) {
            node.forEach(walk);
            return;
        }
        if (!node || typeof node !== 'object' || seenNodes.has(node))
            return;
        seenNodes.add(node);
        const question = (0, exports.questionFromNode)(node);
        if (question && !seenKeys.has(question.key)) {
            seenKeys.add(question.key);
            out.push(question);
        }
        Object.values(node).forEach((value) => {
            if (Array.isArray(value))
                walk(value);
        });
    };
    walk(nodes);
    return out;
};
exports.scriptQuestionsIn = scriptQuestionsIn;
/* A stored answer as a usable value for its question, or null when the row
   holds nothing for it - missing, null, blank text, a number that is not
   one. A checkbox is answered either way, ticked or not. */
const usableAnswer = (kind, raw) => {
    if (raw === undefined || raw === null)
        return null;
    switch (kind) {
        case 'checkbox':
            return raw === true || raw === 'true' || raw === 1 || raw === '1' || raw === 'yes';
        case 'number': {
            if (typeof raw === 'boolean')
                return null;
            const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
            return Number.isFinite(n) && String(raw).trim() !== '' ? n : null;
        }
        case 'dropdown':
        case 'text':
        default: {
            const text = String(raw).trim();
            return text ? text : null;
        }
    }
};
exports.usableAnswer = usableAnswer;
const timeOf = (row) => {
    const at = row.createdAt ? new Date(row.createdAt).getTime() : NaN;
    return Number.isFinite(at) ? at : 0;
};
const isoOf = (row) => {
    const at = timeOf(row);
    return at ? new Date(at).toISOString() : null;
};
const textOrNull = (value) => {
    const text = String(value ?? '').trim();
    return text || null;
};
/* True when the row carries at least one answer to any of the script's
   questions - a checkbox left unticked counts, a row of nulls does not. */
const rowHasAnswer = (questions, row) => {
    const answers = row?.script_answers;
    if (!answers || typeof answers !== 'object')
        return false;
    return questions.some((question) => (0, exports.usableAnswer)(question.kind, answers[question.key]) !== null);
};
exports.rowHasAnswer = rowHasAnswer;
/* The report. Rows may arrive in any order; text samples are the latest
   `textLimit` by the row's own time, newest first. */
const aggregateScriptAnswers = (questions, rows, textLimit = exports.DEFAULT_TEXT_SAMPLES) => {
    const limit = Math.max(1, Math.min(exports.MAX_TEXT_SAMPLES, Math.floor(Number(textLimit) || exports.DEFAULT_TEXT_SAMPLES)));
    const list = (Array.isArray(rows) ? rows : []).filter((row) => row && typeof row === 'object');
    const ordered = [...list].sort((a, b) => timeOf(b) - timeOf(a));
    const callsWithScript = ordered.length;
    const callsWithAnswers = ordered.filter((row) => (0, exports.rowHasAnswer)(questions, row)).length;
    const askedKeys = new Set(questions.map((question) => question.key));
    const extraKeys = new Set();
    ordered.forEach((row) => {
        const answers = row.script_answers;
        if (!answers || typeof answers !== 'object')
            return;
        Object.keys(answers).forEach((key) => {
            if (!askedKeys.has(key) && KEY_PATTERN.test(key) && answers[key] !== null && answers[key] !== undefined) {
                extraKeys.add(key);
            }
        });
    });
    const reports = questions.map((question) => {
        const values = ordered
            .map((row) => ({ row, value: (0, exports.usableAnswer)(question.kind, row.script_answers?.[question.key]) }))
            .filter((entry) => entry.value !== null);
        const answered = values.length;
        const base = {
            key: question.key,
            label: question.label,
            kind: question.kind,
            answered,
            unanswered: callsWithScript - answered,
            answer_rate_percent: share(answered, callsWithScript),
        };
        if (question.kind === 'checkbox') {
            const yes = values.filter((entry) => entry.value === true).length;
            const no = answered - yes;
            return {
                ...base,
                options: [
                    { value: 'Yes', count: yes, percent_of_answered: share(yes, answered), in_script: true },
                    { value: 'No', count: no, percent_of_answered: share(no, answered), in_script: true },
                ],
            };
        }
        if (question.kind === 'dropdown') {
            const counts = new Map();
            values.forEach((entry) => {
                const text = String(entry.value);
                counts.set(text, (counts.get(text) ?? 0) + 1);
            });
            const offered = question.options ?? [];
            const options = offered.map((value) => ({
                value,
                count: counts.get(value) ?? 0,
                percent_of_answered: share(counts.get(value) ?? 0, answered),
                in_script: true,
            }));
            Array.from(counts.keys())
                .filter((value) => !offered.includes(value))
                .sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b))
                .forEach((value) => {
                options.push({
                    value,
                    count: counts.get(value) ?? 0,
                    percent_of_answered: share(counts.get(value) ?? 0, answered),
                    in_script: false,
                });
            });
            return { ...base, options };
        }
        if (question.kind === 'number') {
            const numbers = values.map((entry) => entry.value);
            if (!numbers.length)
                return { ...base, number: null };
            const sum = numbers.reduce((total, n) => total + n, 0);
            return {
                ...base,
                number: {
                    min: Math.min(...numbers),
                    avg: round2(sum / numbers.length),
                    max: Math.max(...numbers),
                    count: numbers.length,
                },
            };
        }
        const samples = values.slice(0, limit).map(({ row, value }) => ({
            text: String(value),
            at: isoOf(row),
            contact: textOrNull(row.contactName) || textOrNull(row.contactPhone),
            agent: textOrNull(row.disposition?.fullName),
            call_id: textOrNull(row.sipCallId),
            via: textOrNull(row.serviceDetail?.name),
        }));
        return { ...base, text: { samples, total: answered } };
    });
    return {
        calls_with_script: callsWithScript,
        calls_with_answers: callsWithAnswers,
        answer_rate_percent: share(callsWithAnswers, callsWithScript),
        questions: reports,
        extra_keys: Array.from(extraKeys).sort(),
    };
};
exports.aggregateScriptAnswers = aggregateScriptAnswers;

    return exports;
})();
/* script-answers-report:consts:begin */
/* The answers report reads at most this many calls of a script; a longer
   range says so in the answer (`truncated`) rather than timing out. */
const MAX_REPORT_ROWS = 10000;
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
/* "2026-09-01" is that whole day; anything else is read as a moment. */
const rangeEdge = (raw, end) => {
    const text = String(raw ?? "").trim();
    if (!text)
        return null;
    const date = new Date(DAY_ONLY.test(text) ? `${text}T${end ? "23:59:59.999" : "00:00:00.000"}Z` : text);
    return Number.isFinite(date.getTime()) ? date : null;
};
/* script-answers-report:consts:end */
class CallScriptRepository extends BaseTenantRepository_1.BaseTenantRepository {
    static getAuditDisplayName(userData) {
        const fullName = [userData?.first_name, userData?.last_name]
            .map((value) => value?.toString()?.trim())
            .filter(Boolean)
            .join(" ")
            .trim();
        return fullName || userData?.username || userData?.email || null;
    }
    /* The campaigns and queues that point at a script, by name, at most five
       of each. Both live in the main database, scoped by company. Used before
       a delete and before an unpublish: either would leave an agent with
       "unable to load script" on a live call. */
    static async holdersOf(scriptId, userData) {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const CampaignModel = mainDB.models.campaign;
        const QueueModel = mainDB.models.queues;
        const [campaignsUsing, queuesUsing] = await Promise.all([
            CampaignModel
                ? CampaignModel.find({ script: scriptId, company_uuid: String(userData.company_uuid) }, { name: 1 }).limit(5).lean()
                : Promise.resolve([]),
            QueueModel
                ? QueueModel.find({ script: scriptId, company_uuid: String(userData.company_uuid) }, { name: 1 }).limit(5).lean()
                : Promise.resolve([]),
        ]);
        return [
            ...campaignsUsing.map((c) => `campaign "${c.name}"`),
            ...queuesUsing.map((q) => `queue "${q.name}"`),
        ];
    }
    static async upsert(requestData, userData) {
        try {
            if (requestData?.uuid && !mongoose_1.Types.ObjectId.isValid(requestData.uuid)) {
                throw new HttpException_1.HttpException(422, `The provided Call Script ID is invalid.`);
            }
            const tenantDB = await this.getTenantDBFromUser(userData);
            const CallScriptModal = tenantDB.models.call_script;
            const auditDisplayName = this.getAuditDisplayName(userData);
            /* Pages, when the client sends them, are checked as a whole: every
               rule must point at a page that exists. `script` is then page one,
               so anything still reading one body sees the opening page. A client
               that sends no pages is saving the old single-body shape. */
            const pagesGiven = Array.isArray(requestData?.pages);
            const pages = pagesGiven ? (0, CallScriptPages_1.normalizeScriptPages)(requestData.pages) : [];
            if (pagesGiven) {
                const problems = (0, CallScriptPages_1.scriptPageProblems)(pages);
                if (problems.length) {
                    throw new HttpException_1.HttpException(422, problems.join(" "));
                }
            }
            const script = pagesGiven && pages.length ? (0, CallScriptPages_1.firstPageBody)(pages, null) : (requestData?.script || null);
            const requestedStatus = requestData?.status ? String(requestData.status).trim().toLowerCase() : "";
            const status = requestedStatus === "draft" ? "draft" : requestedStatus === "published" ? "published" : null;
            let existing = null;
            if (requestData?.uuid && requestData?.uuid !== '') {
                existing = await CallScriptModal.findOne({ _id: requestData?.uuid }, { status: 1 }).lean();
                if (!existing) {
                    throw new HttpException_1.HttpException(404, `Call Script ID does not exist.`);
                }
            }
            const nameExists = await CallScriptModal.findOne({ name: requestData?.name, company_uuid: { $eq: userData?.company_uuid }, ...(requestData?.client_uuid && { client_uuid: requestData.client_uuid }), _id: { $ne: requestData?.uuid } });
            if (nameExists) {
                throw new HttpException_1.HttpException(422, requestData?.client_uuid
                    ? "Call Script name is already taken for this Client."
                    : "Call Script name is already taken for this Company.");
            }
            if (requestData.uuid && mongoose_1.default.Types.ObjectId.isValid(requestData.uuid)) {
                /* Taking a script back to draft while a campaign or a queue
                   still points at it would blank the agent's panel mid-campaign.
                   Say which ones, so the admin can move them first. */
                if (status === "draft" && (0, CallScriptPages_1.isPublished)(existing)) {
                    const holders = await this.holdersOf(String(requestData.uuid), userData);
                    if (holders.length) {
                        throw new HttpException_1.HttpException(422, `This script is in use by ${holders.join(", ")}. Give ${holders.length === 1 ? "it" : "them"} another script before unpublishing.`);
                    }
                }
                await CallScriptModal.findOneAndUpdate({
                    _id: requestData.uuid,
                    company_uuid: userData?.company_uuid,
                    ...(requestData?.client_uuid && { client_uuid: requestData.client_uuid })
                }, {
                    $set: {
                        name: requestData?.name,
                        script,
                        pages,
                        dialMethod: requestData?.dialMethod || null,
                        isTemplate: Boolean(requestData?.isTemplate),
                        description: String(requestData?.description ?? "").trim(),
                        /* No status in the request keeps the one it has:
                           editing a published script does not unpublish it. */
                        ...(status ? { status } : {}),
                        updatedById: userData?.user_uuid,
                        updatedByName: auditDisplayName,
                        // client_uuid: requestData.client_uuid || null,
                    },
                    $setOnInsert: {
                        company_uuid: userData?.company_uuid,
                        createdById: userData?.user_uuid,
                        createdByName: auditDisplayName,
                    }
                }, {
                    upsert: true,
                    returnDocument: "after",
                    runValidators: true
                });
            }
            else {
                await CallScriptModal.create({
                    company_uuid: userData?.company_uuid,
                    createdById: userData?.user_uuid,
                    createdByName: auditDisplayName,
                    updatedById: userData?.user_uuid,
                    updatedByName: auditDisplayName,
                    name: requestData?.name,
                    script,
                    pages,
                    dialMethod: requestData?.dialMethod || null,
                    isTemplate: Boolean(requestData?.isTemplate),
                    description: String(requestData?.description ?? "").trim(),
                    /* A client that says nothing gets a published script, as
                       every save did before drafts existed. */
                    status: status || "published",
                    client_uuid: requestData.client_uuid || null,
                });
            }
            return { messages: "Call script saved successfully." };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error) {
                throw new HttpException_1.HttpException(422, `${error.message}`);
            }
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async list(requestData, userData) {
        try {
            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 25;
            const search = requestData?.search?.toString()?.trim() || "";
            const filters = requestData?.filters || [];
            const skip = (page - 1) * limit;
            // 1. Precise Match Stage
            const matchStage = {
                company_uuid: userData?.company_uuid,
                ...(requestData?.client_uuid && { client_uuid: requestData.client_uuid })
            };
            // Use a more targeted search if possible; $or with many regex can be slow
            if (search) {
                matchStage.$or = [
                    { name: { $regex: search, $options: "i" } },
                    { extension: { $regex: search, $options: "i" } }
                ];
            }
            const dialMethodValues = Array.from(new Set(filters
                .filter((filter) => filter?.key === "dialMethod")
                .flatMap((filter) => Array.isArray(filter.value) ? filter.value : [filter.value])
                .map((value) => value?.toString()?.trim())
                .filter(Boolean)));
            if (dialMethodValues.length === 1) {
                matchStage.dialMethod = dialMethodValues[0];
            }
            else if (dialMethodValues.length > 1) {
                matchStage.dialMethod = { $in: dialMethodValues };
            }
            /* Templates and scripts share one collection and one list route.
               The screen asks for one or the other; with no word either way it
               gets scripts only, so a picker never offers a template to a
               campaign or a queue. */
            const templateFilter = filters.find((filter) => filter?.key === "isTemplate");
            const wantTemplates = templateFilter
                ? String(templateFilter.value).toLowerCase() === "true"
                : false;
            matchStage.isTemplate = wantTemplates ? true : { $ne: true };
            /* Drafts. The list screen shows both and says which is which; a
               picker asks for published only. A row saved before drafts existed
               has no status and is published, so "published" is "not draft". */
            const statusFilter = filters.find((filter) => filter?.key === "status");
            const wantStatus = String(statusFilter?.value ?? "").trim().toLowerCase();
            if (wantStatus === "draft") {
                matchStage.status = "draft";
            }
            else if (wantStatus === "published") {
                matchStage.status = { $ne: "draft" };
            }
            // Optimized Pipeline
            const pipeline = [
                { $match: matchStage },
                {
                    $facet: {
                        rows: [
                            { $sort: { createdAt: -1 } },
                            { $skip: skip },
                            { $limit: limit },
                            // Project only necessary fields for the list to save memory
                            {
                                $project: {
                                    _id: 1,
                                    createdById: 1,
                                    createdByName: 1,
                                    updatedById: 1,
                                    updatedByName: 1,
                                    name: 1,
                                    script: 1,
                                    pages: 1,
                                    dialMethod: 1,
                                    isTemplate: 1,
                                    description: 1,
                                    status: 1,
                                    createdAt: 1,
                                    updatedAt: 1,
                                }
                            }
                        ],
                        total: [{ $count: "count" }],
                    },
                },
                {
                    $project: {
                        rows: 1,
                        total: { $ifNull: [{ $arrayElemAt: ["$total.count", 0] }, 0] },
                    },
                },
            ];
            const tenantDB = await this.getTenantDBFromUser(userData);
            const CallScriptModal = tenantDB.models.call_script;
            // 3. Execution
            const [result] = await CallScriptModal.aggregate(pipeline);
            const rows = result?.rows || [];
            const total = result?.total || 0;
            return {
                rows,
                total,
                page,
                limit,
                totalPages: total > 0 ? Math.ceil(total / limit) : 0,
            };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error) {
                throw new HttpException_1.HttpException(422, `${error.message}`);
            }
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async delete(requestData, userData) {
        try {
            if (!requestData) {
                throw new HttpException_1.HttpException(422, `No data received.`);
            }
            if (requestData?.uuid && !mongoose_1.Types.ObjectId.isValid(requestData.uuid)) {
                throw new HttpException_1.HttpException(422, `The provided Call Script ID is invalid.`);
            }
            const tenantDB = await this.getTenantDBFromUser(userData);
            const CallScriptModal = tenantDB.models.call_script;
            if (requestData?.uuid && requestData?.uuid !== '') {
                const callScriptExists = await CallScriptModal.exists({ _id: requestData?.uuid });
                if (!callScriptExists) {
                    throw new HttpException_1.HttpException(404, `Call Script ID does not exist.`);
                }
            }
            /* A script a campaign or a queue still points at must not go: the
               reference would dangle and the agent would see "unable to load
               script" on a live call. Say which ones, so the admin can move
               them first. */
            const holders = await this.holdersOf(String(requestData?.uuid), userData);
            if (holders.length) {
                throw new HttpException_1.HttpException(422, `This script is in use by ${holders.join(", ")}. Give ${holders.length === 1 ? "it" : "them"} another script first.`);
            }
            const deleted = await CallScriptModal.findOneAndDelete({
                _id: new mongoose_1.Types.ObjectId(String(requestData?.uuid)),
                company_uuid: String(userData.company_uuid)
            });
            if (!deleted) {
                throw new HttpException_1.HttpException(404, 'Call Script not found');
            }
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, error.message);
        }
        return { messages: "Call Script deleted successfully." };
    }
    /* script-answers-report:method:begin */
    /* What agents recorded against one script's questions, over a date range,
       for the whole company or for one campaign or queue.

       Which calls used the script: every notes/disposition row that names it
       (`scriptId`, written by the screen since this report exists), plus -
       for rows saved before that field - every row that came through a
       campaign or a queue pointing at the script today. Both are scoped to
       the caller's company. The rows live in the tenant database; campaigns
       and queues in the main one. */
    static async answersReport(requestData, userData) {
        const scriptId = String(requestData?.scriptId ?? "").trim();
        if (!OBJECT_ID.test(scriptId)) {
            throw new HttpException_1.HttpException(422, "Pick a script to report on.");
        }
        const from = rangeEdge(requestData?.from, false);
        const to = rangeEdge(requestData?.to, true);
        if (!from || !to) {
            throw new HttpException_1.HttpException(422, "The date range is not valid.");
        }
        if (from.getTime() > to.getTime()) {
            throw new HttpException_1.HttpException(422, "The range ends before it starts.");
        }
        const companyUuid = String(userData?.company_uuid ?? "");
        const tenantDB = await this.getTenantDBFromUser(userData);
        const CallScriptModal = tenantDB.models.call_script;
        const script = await CallScriptModal
            .findOne({ _id: new mongoose_1.Types.ObjectId(scriptId), company_uuid: companyUuid }, { name: 1, script: 1, pages: 1 })
            .lean();
        if (!script) {
            throw new HttpException_1.HttpException(404, "This script does not exist.");
        }
        const questions = (0, ScriptAnswersReport_1.scriptQuestionsIn)([script.script, script.pages]);
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const CampaignModel = mainDB.models.campaign;
        const QueueModel = mainDB.models.queues;
        const [campaigns, queues] = await Promise.all([
            CampaignModel
                ? CampaignModel.find({ script: scriptId, company_uuid: companyUuid }, { name: 1 }).lean()
                : Promise.resolve([]),
            QueueModel
                ? QueueModel.find({ script: scriptId, company_uuid: companyUuid }, { name: 1 }).lean()
                : Promise.resolve([]),
        ]);
        const holders = [
            ...campaigns.map((row) => ({ id: String(row._id), name: String(row.name ?? ""), type: "campaign" })),
            ...queues.map((row) => ({ id: String(row._id), name: String(row.name ?? ""), type: "queue" })),
        ];
        const narrowedTo = [requestData?.campaignId, requestData?.queueUuid]
            .map((value) => String(value ?? "").trim())
            .filter((value) => OBJECT_ID.test(value));
        const match = {
            company_uuid: companyUuid,
            createdAt: { $gte: from, $lte: to },
            $or: [
                { scriptId },
                { scriptId: { $in: [null, ""] }, "serviceDetail.uuid": { $in: holders.map((holder) => holder.id) } },
            ],
        };
        if (narrowedTo.length) {
            match["serviceDetail.uuid"] = { $in: narrowedTo };
        }
        const NotesModel = tenantDB.models.call_notes_with_disposition;
        const rows = await NotesModel
            .find(match)
            .select("script_answers createdAt contactName contactPhone sipCallId disposition serviceDetail")
            .sort({ createdAt: -1 })
            .limit(MAX_REPORT_ROWS + 1)
            .lean();
        const truncated = rows.length > MAX_REPORT_ROWS;
        const report = (0, ScriptAnswersReport_1.aggregateScriptAnswers)(questions, rows.slice(0, MAX_REPORT_ROWS), Number(requestData?.text_limit) || ScriptAnswersReport_1.DEFAULT_TEXT_SAMPLES);
        return {
            script: { id: scriptId, name: script.name ?? null },
            from: from.toISOString(),
            to: to.toISOString(),
            holders,
            narrowed_to: narrowedTo,
            truncated,
            max_rows: MAX_REPORT_ROWS,
            ...report,
        };
    }
    /* script-answers-report:method:end */
    static async callScriptById(requestData, userData) {
        const { scriptId } = requestData;
        if (!scriptId || !mongoose_1.Types.ObjectId.isValid(scriptId)) {
            throw new HttpException_1.HttpException(400, 'Invalid Call Script ID');
        }
        const tenantDB = await this.getTenantDBFromUser(userData);
        const CallScriptModal = tenantDB.models.call_script;
        const callScriptDetail = await CallScriptModal.findById(scriptId).lean();
        if (!callScriptDetail) {
            throw new HttpException_1.HttpException(404, 'Call Script does not exist');
        }
        /* This route feeds the agent's panel on a live call. A draft is not
           ready to be read to a customer. */
        if (!(0, CallScriptPages_1.isPublished)(callScriptDetail)) {
            throw new HttpException_1.HttpException(422, 'This script is a draft. Publish it under Call scripts and agents will see it.');
        }
        return callScriptDetail;
    }
}
exports.CallScriptRepository = CallScriptRepository;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/repositories/CallScriptRepository.ts?
}