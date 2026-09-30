"use strict";
/* Reads and writes the signed-in person's own five profile fields.
 *
 * Why raw SQL and not the User model
 * ----------------------------------
 * `pronouns` and `interface_language` are new columns. Declaring them on the
 * User model would make Sequelize SELECT them in every `User.findOne` that has
 * no attributes list - and if a server ran that build before the migration,
 * every one of those queries, login included, would fail with "unknown
 * column". Keeping the two columns out of the model means the rest of the API
 * cannot notice them, and this service is the only code that reads them, after
 * a guard has made sure they exist.
 *
 * The guard
 * ---------
 * The first call on each process looks at `users` and adds whichever of the two
 * columns is missing (the migration does the same and is the proper way; the
 * guard covers a server where the migration was not run). The check is cached
 * as a promise so two requests arriving together share one ALTER. If the
 * columns still cannot be found afterwards - no ALTER privilege, say - the
 * request fails with a clear message rather than saving three fields and
 * silently dropping two. */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.writeSelfProfile = exports.readSelfProfile = exports.resetSelfProfileColumnsCheck = exports.ensureSelfProfileColumns = void 0;
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const profileSelfLogic_1 = require("./profileSelfLogic");
let ensured = null;
const columnsOfUsers = () => __awaiter(void 0, void 0, void 0, function* () {
    const described = yield database_1.sequelize.getQueryInterface().describeTable("users");
    return Object.keys(described || {});
});
const ensureSelfProfileColumns = () => {
    if (!ensured) {
        ensured = (() => __awaiter(void 0, void 0, void 0, function* () {
            const missing = (0, profileSelfLogic_1.missingColumns)(yield columnsOfUsers());
            for (const name of missing) {
                const def = profileSelfLogic_1.SELF_PROFILE_NEW_COLUMNS.find((c) => c.name === name);
                if (!def)
                    continue;
                try {
                    yield database_1.sequelize.query(`ALTER TABLE \`users\` ADD COLUMN \`${def.name}\` ${def.sql}`);
                    console.warn(`[profile-self] added users.${def.name} (the migration had not been run)`);
                }
                catch (err) {
                    /* A parallel process may have added it a moment ago. */
                    if (!/duplicate column/i.test(String((err === null || err === void 0 ? void 0 : err.message) || err)))
                        throw err;
                }
            }
            const still = (0, profileSelfLogic_1.missingColumns)(yield columnsOfUsers());
            if (still.length) {
                throw new Error(`users.${still.join(", users.")} missing and could not be added; run the migration.`);
            }
        }))().catch((err) => {
            /* Do not cache a failure: the next request tries again. */
            ensured = null;
            throw err;
        });
    }
    return ensured;
};
exports.ensureSelfProfileColumns = ensureSelfProfileColumns;
/* For tests and for a process that knows the migration just ran. */
const resetSelfProfileColumnsCheck = () => {
    ensured = null;
};
exports.resetSelfProfileColumnsCheck = resetSelfProfileColumnsCheck;
const readSelfProfile = (userUuid) => __awaiter(void 0, void 0, void 0, function* () {
    yield (0, exports.ensureSelfProfileColumns)();
    const rows = yield database_1.sequelize.query("select uuid, first_name, last_name, job_title, pronouns, interface_language from users where uuid = ? and deleted_at is null limit 1", { replacements: [userUuid], type: sequelize_1.QueryTypes.SELECT });
    return rows[0] || null;
});
exports.readSelfProfile = readSelfProfile;
const writeSelfProfile = (userUuid, values) => __awaiter(void 0, void 0, void 0, function* () {
    yield (0, exports.ensureSelfProfileColumns)();
    const sets = [];
    const params = [];
    for (const [key, value] of Object.entries(values)) {
        sets.push(`\`${key}\` = ?`);
        params.push(value !== null && value !== void 0 ? value : null);
    }
    if (sets.length) {
        sets.push("`updated_at` = now()");
        params.push(userUuid);
        yield database_1.sequelize.query(`update users set ${sets.join(", ")} where uuid = ? and deleted_at is null`, {
            replacements: params,
        });
    }
    return (0, exports.readSelfProfile)(userUuid);
});
exports.writeSelfProfile = writeSelfProfile;
