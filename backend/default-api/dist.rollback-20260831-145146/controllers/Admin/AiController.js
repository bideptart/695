"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const BaseController_1 = __importDefault(require("../BaseController"));
const AiAgentType_1 = __importDefault(require("../../models/AiAgentType"));
const sequelize_1 = require("sequelize");
const paginate_1 = require("../../utils/paginate");
const AzureTtsVoice_1 = __importDefault(require("../../models/AzureTtsVoice"));
const azureTtsHelper_1 = require("../../helpers/azureTtsHelper");
class AiController extends BaseController_1.default {
    constructor() {
        super();
        this.getActiveAgents = this.getActiveAgents.bind(this);
        this.getAiUsages = this.getAiUsages.bind(this);
        this.updateWelcomeGreeting = this.updateWelcomeGreeting.bind(this);
        this.updateVoicePrompt = this.updateVoicePrompt.bind(this);
        this.updateChatPrompt = this.updateChatPrompt.bind(this);
        this.aiVoiceList = this.aiVoiceList.bind(this);
        this.aiVoicePreview = this.aiVoicePreview.bind(this);
        this.aiVoiceEnabled = this.aiVoiceEnabled.bind(this);
    }
    buildFilterWhere(filter = [], model, allowedFilterKeys) {
        const where = {};
        if (!Array.isArray(filter) || !filter.length) {
            return where;
        }
        filter.forEach(({ key, value }) => {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j;
            const filterKey = String(key !== null && key !== void 0 ? key : "").trim();
            if (!allowedFilterKeys.has(filterKey)) {
                return;
            }
            const attribute = model.rawAttributes[filterKey];
            if (!attribute) {
                return;
            }
            const attributeType = String((_h = (_e = (_b = (_a = attribute === null || attribute === void 0 ? void 0 : attribute.type) === null || _a === void 0 ? void 0 : _a.key) !== null && _b !== void 0 ? _b : (_d = (_c = attribute === null || attribute === void 0 ? void 0 : attribute.type) === null || _c === void 0 ? void 0 : _c.constructor) === null || _d === void 0 ? void 0 : _d.key) !== null && _e !== void 0 ? _e : (_g = (_f = attribute === null || attribute === void 0 ? void 0 : attribute.type) === null || _f === void 0 ? void 0 : _f.toSql) === null || _g === void 0 ? void 0 : _g.call(_f)) !== null && _h !== void 0 ? _h : "").toUpperCase();
            const filterValue = String(value !== null && value !== void 0 ? value : "").trim();
            if (!filterValue) {
                return;
            }
            if (attributeType === "BOOLEAN") {
                const normalizedValue = filterValue.toLowerCase();
                if (["1", "true", "yes"].includes(normalizedValue)) {
                    where[filterKey] = true;
                }
                else if (["0", "false", "no"].includes(normalizedValue)) {
                    where[filterKey] = false;
                }
                return;
            }
            if (attributeType === "JSON") {
                where[sequelize_1.Op.and] = [
                    ...((_j = where[sequelize_1.Op.and]) !== null && _j !== void 0 ? _j : []),
                    (0, sequelize_1.where)((0, sequelize_1.fn)("JSON_SEARCH", (0, sequelize_1.col)(filterKey), "one", `%${filterValue}%`), { [sequelize_1.Op.ne]: null }),
                ];
                return;
            }
            if (["STRING", "TEXT", "UUID", "ENUM"].includes(attributeType)) {
                where[filterKey] = {
                    [sequelize_1.Op.like]: `%${filterValue}%`,
                };
                return;
            }
            where[filterKey] = {
                [sequelize_1.Op.eq]: value,
            };
        });
        return where;
    }
    getActiveAgents(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const { page = 1, limit = 10, filter = [], search = null, } = req.body;
                const where = {
                    active: true,
                };
                const allowedFilterKeys = new Set([
                    "uuid",
                    "label",
                ]);
                if (Array.isArray(filter) && filter.length) {
                    filter.forEach(({ key, value }) => {
                        if (!allowedFilterKeys.has(key)) {
                            return;
                        }
                        where[key] = {
                            [sequelize_1.Op.like]: `%${value}%`,
                        };
                    });
                }
                if (search) {
                    where[sequelize_1.Op.or] = [
                        {
                            label: {
                                [sequelize_1.Op.like]: `%${search}%`,
                            },
                        },
                        {
                            welcome_greeting: {
                                [sequelize_1.Op.like]: `%${search}%`,
                            },
                        },
                        {
                            voicePrompt: {
                                [sequelize_1.Op.like]: `%${search}%`,
                            },
                        },
                        {
                            chatPrompt: {
                                [sequelize_1.Op.like]: `%${search}%`,
                            },
                        },
                    ];
                }
                const agents = yield AiAgentType_1.default.findAll({
                    where,
                    attributes: [
                        "uuid",
                        "label",
                        "value",
                        "welcome_greeting",
                        "voicePrompt",
                        "chatPrompt",
                        "updated_at",
                    ],
                    order: [["id", "ASC"]],
                    raw: true,
                });
                const mergedAgents = agents.map((agent) => {
                    const { value } = agent, agentData = __rest(agent, ["value"]);
                    return Object.assign(Object.assign({}, agentData), { agentType: value, calls: 0, minutes: 0 });
                });
                const offset = (page - 1) * limit;
                const paginatedAgents = mergedAgents.slice(offset, offset + limit);
                return this.sendSuccess(res, "Success", yield (0, paginate_1.paginate)(req, {
                    count: mergedAgents.length,
                    rows: paginatedAgents,
                }, { limit, page }));
            }
            catch (err) {
                console.error("Get Active Agents Error:", err);
                return this.sendError(res, (_a = err.message) !== null && _a !== void 0 ? _a : "Failed to fetch active agents.", null, 500);
            }
        });
    }
    getAiUsages(_req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                return this.sendSuccess(res, "Success", []);
            }
            catch (err) {
                console.error("Get AI Usages Error:", err);
                return this.sendError(res, (_a = err.message) !== null && _a !== void 0 ? _a : "Failed to fetch AI usages.", null, 500);
            }
        });
    }
    updateWelcomeGreeting(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid, welcome_greeting } = req.body;
            const agent = yield AiAgentType_1.default.findOne({
                where: { uuid },
            });
            if (!agent) {
                return this.sendError(res, "AI agent not found.");
            }
            yield agent.update({
                welcome_greeting,
            });
            return this.sendSuccess(res, "Welcome greeting updated successfully.");
        });
    }
    updateVoicePrompt(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid, voicePrompt } = req.body;
            const agent = yield AiAgentType_1.default.findOne({
                where: { uuid },
            });
            if (!agent) {
                return this.sendError(res, "AI agent not found.");
            }
            yield agent.update({
                voicePrompt,
            });
            return this.sendSuccess(res, "Voice prompt updated successfully.");
        });
    }
    updateChatPrompt(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid, chatPrompt } = req.body;
            const agent = yield AiAgentType_1.default.findOne({
                where: { uuid },
            });
            if (!agent) {
                return this.sendError(res, "AI agent not found.");
            }
            yield agent.update({
                chatPrompt,
            });
            return this.sendSuccess(res, "Chat prompt updated successfully.");
        });
    }
    aiVoiceList(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { page = 1, limit = 10, filter = [], search = null, } = req.body;
            const allowedFilterKeys = new Set([
                "display_name",
                "local_name",
                "short_name",
                "gender",
                "locale",
                "voice_type",
                "voice_tag_model_series",
                "enabled",
            ]);
            const where = this.buildFilterWhere(filter, AzureTtsVoice_1.default, allowedFilterKeys);
            if (search) {
                where[sequelize_1.Op.or] = [
                    { display_name: { [sequelize_1.Op.like]: `%${search}%` } },
                    { local_name: { [sequelize_1.Op.like]: `%${search}%` } },
                    { short_name: { [sequelize_1.Op.like]: `%${search}%` } },
                    { gender: { [sequelize_1.Op.like]: `%${search}%` } },
                    { locale: { [sequelize_1.Op.like]: `%${search}%` } },
                    { voice_type: { [sequelize_1.Op.like]: `%${search}%` } },
                ];
            }
            const voices = yield AzureTtsVoice_1.default.findAndCountAll({
                where,
                attributes: [
                    "uuid",
                    "display_name",
                    "local_name",
                    "short_name",
                    "gender",
                    "locale",
                    "voice_type",
                    "voice_tag_model_series",
                    "enabled",
                ],
                order: [
                    ["locale", "ASC"],
                    ["display_name", "ASC"],
                ],
                limit,
                offset: (page - 1) * limit,
                raw: true,
                benchmark: true,
                logging: (_sql, _timing) => {
                    console.log("AdminAiController ~ aiVoiceList ~ _timing: ", _timing);
                    console.log("AdminAiController ~ aiVoiceList ~ _sql: ", _sql);
                },
            });
            return this.sendSuccess(res, "Success", yield (0, paginate_1.paginate)(req, voices, { limit, page }));
        });
    }
    aiVoicePreview(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const short_name = String((_b = (_a = req.body) === null || _a === void 0 ? void 0 : _a.short_name) !== null && _b !== void 0 ? _b : "").trim();
            const voiceDetails = yield AzureTtsVoice_1.default.findOne({
                where: { short_name },
                attributes: ["short_name", "locale"],
                raw: true,
            });
            if (!voiceDetails) {
                const error = new Error("Voice not found or disabled");
                error.statusCode = 422;
                throw error;
            }
            const locale = String(voiceDetails.locale);
            const previewTextByLocale = {
                "en-US": "Hello, this is a preview of the voice. Please listen to this voice sample before selecting your preferred voice.",
                "hi-IN": "नमस्ते, यह आवाज़ का पूर्वावलोकन है। कृपया अपनी पसंदीदा आवाज़ चुनने से पहले यह नमूना सुनें।",
                "es-ES": "Hola, esta es una vista previa de la voz. Escucha esta muestra antes de elegir tu voz preferida.",
            };
            const text = (_c = previewTextByLocale[locale]) !== null && _c !== void 0 ? _c : previewTextByLocale["en-US"];
            const audioBuffer = yield (0, azureTtsHelper_1.synthesizeAzureTtsSpeech)({
                text,
                shortName: String(voiceDetails.short_name),
                locale,
            });
            return this.sendSuccess(res, "Success", audioBuffer.toString("base64"));
        });
    }
    aiVoiceEnabled(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid, enabled } = req.body;
            const voice = yield AzureTtsVoice_1.default.findOne({
                where: { uuid },
            });
            if (!voice) {
                return this.sendError(res, "Voice not found.");
            }
            yield voice.update({ enabled });
            return this.sendSuccess(res, "Voice enabled status updated successfully.");
        });
    }
}
exports.default = AiController;
