"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.IvrRepository = void 0;
const database_1 = __importDefault(require("../config/database"));
const IvrModel_1 = require("../models/IvrModel");
const HttpException_1 = require("../exceptions/HttpException");
const sequelize_1 = require("sequelize");
class IvrRepository {
}
exports.IvrRepository = IvrRepository;
_a = IvrRepository;
IvrRepository.upsertIvr = async (tenantDbName, tenantUserUuid, ivrData) => {
    var _b, _c, _d, _e, _f, _g, _h, _j;
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    // Initialize the Model with appropriate Sequelize Instance
    const Ivr = (0, IvrModel_1.initIvrModel)(sequelizeInstance);
    try {
        if (ivrData === null || ivrData === void 0 ? void 0 : ivrData.uuid) {
            const uuidExists = await Ivr.findOne({
                where: {
                    uuid: ivrData === null || ivrData === void 0 ? void 0 : ivrData.uuid,
                },
            });
            if (!uuidExists) {
                throw new HttpException_1.HttpException(422, `Invalid UUID`);
            }
            const upsertIvr = await uuidExists.update({
                created_by: tenantUserUuid,
                name: ivrData.name,
                greetings: ivrData === null || ivrData === void 0 ? void 0 : ivrData.greetings,
                settings: ivrData === null || ivrData === void 0 ? void 0 : ivrData.settings,
                greeting_short: ivrData === null || ivrData === void 0 ? void 0 : ivrData.greeting_short,
                invalid_sound: ivrData === null || ivrData === void 0 ? void 0 : ivrData.invalid_sound,
                no_input_sound: ivrData === null || ivrData === void 0 ? void 0 : ivrData.no_input_sound,
                max_failures: ivrData === null || ivrData === void 0 ? void 0 : ivrData.max_failures,
                max_timeouts: ivrData === null || ivrData === void 0 ? void 0 : ivrData.max_timeouts,
                timeout_limit: ivrData === null || ivrData === void 0 ? void 0 : ivrData.timeout_limit,
                exec_on_max_failures: (_b = ivrData.exec_on_max_failures) !== null && _b !== void 0 ? _b : null,
                exec_on_max_timeouts: (_c = ivrData.exec_on_max_timeouts) !== null && _c !== void 0 ? _c : null,
                ivr_option: (_d = ivrData.ivr_option) !== null && _d !== void 0 ? _d : null,
                generic_keys: (_e = ivrData.generic_keys) !== null && _e !== void 0 ? _e : null,
                language: ivrData === null || ivrData === void 0 ? void 0 : ivrData.language,
                site: ivrData === null || ivrData === void 0 ? void 0 : ivrData.site,
                extension: ivrData === null || ivrData === void 0 ? void 0 : ivrData.extension,
            }, { transaction });
            // Commit the transaction
            await transaction.commit();
            return upsertIvr;
        }
        else {
            const extensionExist = await Ivr.findOne({ where: { extension: ivrData === null || ivrData === void 0 ? void 0 : ivrData.extension } });
            if (extensionExist)
                throw new HttpException_1.HttpException(422, `This extension is already in use. Please choose a different one.`);
            const upsertIvr = await Ivr.create({
                created_by: tenantUserUuid,
                name: ivrData.name,
                greetings: ivrData.greetings,
                settings: ivrData.settings,
                greeting_short: ivrData.greeting_short,
                invalid_sound: ivrData.invalid_sound,
                no_input_sound: ivrData.no_input_sound,
                max_failures: ivrData.max_failures,
                max_timeouts: ivrData.max_timeouts,
                timeout_limit: ivrData.timeout_limit,
                exec_on_max_failures: (_f = ivrData.exec_on_max_failures) !== null && _f !== void 0 ? _f : null,
                exec_on_max_timeouts: (_g = ivrData.exec_on_max_timeouts) !== null && _g !== void 0 ? _g : null,
                ivr_option: (_h = ivrData.ivr_option) !== null && _h !== void 0 ? _h : null,
                generic_keys: (_j = ivrData.generic_keys) !== null && _j !== void 0 ? _j : null,
                language: ivrData === null || ivrData === void 0 ? void 0 : ivrData.language,
                site: ivrData === null || ivrData === void 0 ? void 0 : ivrData.site,
                extension: ivrData === null || ivrData === void 0 ? void 0 : ivrData.extension,
            }, { transaction });
            // Commit the transaction
            await transaction.commit();
            return upsertIvr;
        }
    }
    catch (error) {
        // Rollback the transaction in case of any errors
        await transaction.rollback();
        throw new HttpException_1.HttpException(422, `${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
IvrRepository.ivrList = async (tenantDbName, ivrData) => {
    const page = ivrData.page || 1;
    const limit = ivrData.limit || 10;
    const sort = (ivrData === null || ivrData === void 0 ? void 0 : ivrData.sort)
        ? ivrData === null || ivrData === void 0 ? void 0 : ivrData.sort
        : { key: "created_at", desc: true };
    const sortBy = (sort === null || sort === void 0 ? void 0 : sort.key) || "created_at";
    const sortOrder = (sort === null || sort === void 0 ? void 0 : sort.desc) ? "DESC" : "ASC";
    const filter = (ivrData === null || ivrData === void 0 ? void 0 : ivrData.filter) || [];
    const where = {};
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    // Initialize the Model with appropriate Sequelize Instance
    const Ivr = (0, IvrModel_1.initIvrModel)(sequelizeInstance);
    if (filter.length) {
        filter.forEach(({ key, value }) => {
            if (key === 'name') {
                where[key] = { [sequelize_1.Op.like]: `%${value}%` };
            }
            else {
                where[key] = value;
            }
        });
    }
    const { count, rows } = await Ivr.findAndCountAll({
        attributes: [
            "uuid",
            "created_by",
            "name",
            "greetings",
            "settings",
            "greeting_short",
            "invalid_sound",
            "no_input_sound",
            "max_failures",
            "max_timeouts",
            "timeout_limit",
            "exec_on_max_failures",
            "exec_on_max_timeouts",
            "ivr_option",
            "generic_keys",
            "language",
            "site",
            "extension",
            "did_number",
            "created_at",
        ],
        limit,
        offset: (page - 1) * limit,
        order: [[sortBy, sortOrder]],
        distinct: true,
        where: where,
    });
    // Post-process data from JSON string to object
    const processedIvr = await Promise.all(rows.map(async (ivr) => {
        return Object.assign(Object.assign({}, ivr.toJSON()), { exec_on_max_failures: ivr.exec_on_max_failures
                ? JSON.parse(ivr.exec_on_max_failures)
                : null, exec_on_max_timeouts: ivr.exec_on_max_timeouts
                ? JSON.parse(ivr.exec_on_max_timeouts)
                : null });
    }));
    const totalPages = Math.ceil(count / limit);
    return {
        limit,
        currentPage: page,
        totalItems: count,
        totalPages,
        rows: processedIvr,
    };
};
IvrRepository.ivrDelete = async (tenantDbName, ivrData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    // Initialize the Model with appropriate Sequelize Instance
    const Ivr = (0, IvrModel_1.initIvrModel)(sequelizeInstance);
    try {
        const deleteIvr = await Ivr.destroy({
            where: {
                uuid: ivrData === null || ivrData === void 0 ? void 0 : ivrData.uuid,
            },
        });
        if (deleteIvr > 0) {
            await transaction.commit();
            return deleteIvr;
        }
        else {
            throw new HttpException_1.HttpException(422, `No record found with the given UUID`);
        }
    }
    catch (error) {
        await transaction.rollback();
        throw new HttpException_1.HttpException(422, `${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
IvrRepository.ivrInfo = async (tenantDbName, uuid) => {
    if (!uuid) {
        throw new HttpException_1.HttpException(422, `Please provide uuid!`);
    }
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const Ivr = (0, IvrModel_1.initIvrModel)(sequelizeInstance);
    try {
        let response = await Ivr.findOne({ where: { uuid } });
        if (!response) {
            throw new HttpException_1.HttpException(422, `Record does not exist!`);
        }
        return { response };
    }
    catch (error) {
        throw new HttpException_1.HttpException(422, `${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
IvrRepository.setDeleteMemberStatusIvr = async (tenantDbName, request) => {
    try {
        if (!(request === null || request === void 0 ? void 0 : request.extension)) {
            throw new HttpException_1.HttpException(422, `Please provide extension!`);
        }
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const extension = request === null || request === void 0 ? void 0 : request.extension;
        const newExtension = request === null || request === void 0 ? void 0 : request.logged_user_extension;
        const newName = request === null || request === void 0 ? void 0 : request.logged_user_name;
        const extensionValue = String(extension);
        const shouldUpdateValue = newExtension !== undefined && newExtension !== null;
        const shouldUpdateName = newName !== undefined && newName !== null;
        const newExtensionValue = shouldUpdateValue ? String(newExtension) : null;
        const parseJsonSafe = (value) => {
            if (value === null || value === undefined || typeof value !== 'string') {
                return { value, parsed: true };
            }
            try {
                return { value: JSON.parse(value), parsed: true };
            }
            catch (_b) {
                return { value, parsed: false };
            }
        };
        const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
        const isMatch = (value) => String(value) === extensionValue;
        const updateValueIfMatch = (obj, key) => {
            if (!obj || !shouldUpdateValue || !isMatch(obj === null || obj === void 0 ? void 0 : obj[key]) || String(obj === null || obj === void 0 ? void 0 : obj[key]) === newExtensionValue) {
                return false;
            }
            obj[key] = newExtension;
            return true;
        };
        const updateNameIfMatch = (obj, key) => {
            if (!obj || !shouldUpdateName || (obj === null || obj === void 0 ? void 0 : obj[key]) === newName) {
                return false;
            }
            obj[key] = newName;
            return true;
        };
        const serializeForUpdate = (raw, parsed, value, changed) => {
            if (!parsed) {
                return raw;
            }
            if (!changed && typeof raw === 'string') {
                return raw;
            }
            return JSON.stringify(value !== null && value !== void 0 ? value : null);
        };
        /** Find IVRs containing this extension */
        const ivrs = await sequelizeInstance.query(`
                SELECT uuid, settings, ivr_option, generic_keys
                FROM ivrs
                WHERE
                    JSON_SEARCH(settings, 'one', :extension) IS NOT NULL
                    OR JSON_SEARCH(ivr_option, 'one', :extension) IS NOT NULL
                    OR JSON_SEARCH(generic_keys, 'one', :extension) IS NOT NULL
                `, {
            replacements: { extension },
            type: sequelize_1.QueryTypes.SELECT
        });
        for (const ivr of ivrs) {
            const settingsRaw = ivr.settings;
            const ivrOptionRaw = ivr.ivr_option;
            const genericKeysRaw = ivr.generic_keys;
            const settingsParsed = parseJsonSafe(settingsRaw);
            const ivrOptionParsed = parseJsonSafe(ivrOptionRaw);
            const genericKeysParsed = parseJsonSafe(genericKeysRaw);
            const settings = isPlainObject(settingsParsed.value) ? settingsParsed.value : null;
            const ivrOption = Array.isArray(ivrOptionParsed.value) ? ivrOptionParsed.value : null;
            const genericKeys = isPlainObject(genericKeysParsed.value) ? genericKeysParsed.value : null;
            let settingsChanged = false;
            let ivrOptionChanged = false;
            let genericKeysChanged = false;
            /** ---------- SETTINGS ---------- */
            const operationalHours = settings === null || settings === void 0 ? void 0 : settings.operational_hours;
            if (operationalHours) {
                const closedHourAction = operationalHours === null || operationalHours === void 0 ? void 0 : operationalHours.closed_hour_action;
                if (closedHourAction && isMatch(closedHourAction === null || closedHourAction === void 0 ? void 0 : closedHourAction.value)) {
                    settingsChanged = updateValueIfMatch(closedHourAction, 'value') || settingsChanged;
                    settingsChanged = updateNameIfMatch(closedHourAction, 'value_label') || settingsChanged;
                }
                if (Array.isArray(operationalHours === null || operationalHours === void 0 ? void 0 : operationalHours.holidays)) {
                    for (const holiday of operationalHours.holidays) {
                        if (holiday && isMatch(holiday === null || holiday === void 0 ? void 0 : holiday.value)) {
                            settingsChanged = updateValueIfMatch(holiday, 'value') || settingsChanged;
                            settingsChanged = updateNameIfMatch(holiday, 'name') || settingsChanged;
                        }
                    }
                }
            }
            /** ---------- IVR OPTION ---------- */
            if (Array.isArray(ivrOption)) {
                for (const opt of ivrOption) {
                    if (opt && isMatch(opt === null || opt === void 0 ? void 0 : opt.value)) {
                        ivrOptionChanged = updateValueIfMatch(opt, 'value') || ivrOptionChanged;
                        ivrOptionChanged = updateNameIfMatch(opt, 'label') || ivrOptionChanged;
                    }
                }
            }
            /** ---------- GENERIC KEYS ---------- */
            if (genericKeys) {
                const timeoutAction = genericKeys === null || genericKeys === void 0 ? void 0 : genericKeys.timeout_action;
                if (timeoutAction && isMatch(timeoutAction === null || timeoutAction === void 0 ? void 0 : timeoutAction.value)) {
                    genericKeysChanged = updateValueIfMatch(timeoutAction, 'value') || genericKeysChanged;
                    genericKeysChanged = updateNameIfMatch(timeoutAction, 'label') || genericKeysChanged;
                }
                const failureAction = genericKeys === null || genericKeys === void 0 ? void 0 : genericKeys.failure_action;
                if (failureAction && isMatch(failureAction === null || failureAction === void 0 ? void 0 : failureAction.value)) {
                    genericKeysChanged = updateValueIfMatch(failureAction, 'value') || genericKeysChanged;
                    genericKeysChanged = updateNameIfMatch(failureAction, 'label') || genericKeysChanged;
                }
            }
            /** ---------- UPDATE ---------- */
            if (settingsChanged || ivrOptionChanged || genericKeysChanged) {
                await sequelizeInstance.query(`
                        UPDATE ivrs
                        SET
                            settings = :settings,
                            ivr_option = :ivr_option,
                            generic_keys = :generic_keys
                        WHERE uuid = :uuid
                        `, {
                    replacements: {
                        uuid: ivr.uuid,
                        settings: serializeForUpdate(settingsRaw, settingsParsed.parsed, settings, settingsChanged),
                        ivr_option: serializeForUpdate(ivrOptionRaw, ivrOptionParsed.parsed, ivrOption, ivrOptionChanged),
                        generic_keys: serializeForUpdate(genericKeysRaw, genericKeysParsed.parsed, genericKeys, genericKeysChanged)
                    },
                    type: sequelize_1.QueryTypes.UPDATE
                });
            }
        }
        return true;
    }
    catch (error) {
        throw new HttpException_1.HttpException(422, `${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
//# sourceMappingURL=IvrRepository.js.map