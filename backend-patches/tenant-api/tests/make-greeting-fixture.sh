#!/usr/bin/env bash
# Build a stand-in for tenant-api's IvrFilesRepository.js, plus the sibling
# modules the guard requires, in $1.
#
# WHAT THIS FIXTURE IS, AND IS NOT.
#
# It is NOT a copy of the target. `IvrFilesRepository.js` is not in this
# repository and this lane could not read 181, so nothing here claims to be the
# live bytes.
#
# What it IS: the anchor line exactly as the coordinator read it on 181, wrapped
# in the module shape and the connection idiom TRANSCRIBED from a live
# tenant-api dist file that IS in this repository --
# backend-patches/tenant-api/running/CallListRepository.js -- where
# `(0, database_1.default)(tenantDbName)` appears 20 times,
# `initIvrModel(sequelizeInstance)` at :3304 and
# `new HttpException_1.HttpException(422, ...)` at :175 and elsewhere.
#
# It also carries a COMMENTED-OUT duplicate of the anchor, because that is the
# hazard that has bitten this project repeatedly and an anchor count that cannot
# see comments is an anchor count that will one day patch a dead copy.

set -euo pipefail
DIR="$1"
mkdir -p "$DIR/repositories" "$DIR/models" "$DIR/config" "$DIR/exceptions"

cat > "$DIR/config/database.js" <<'EOF'
/* Stub. The real one returns a sequelize instance for a tenant database. */
let mode = "ok";
const setMode = (next) => { mode = next; };
const database = (tenantDbName) => {
    if (mode === "throw") throw new Error("connection refused");
    if (mode === "null") return null;
    return { name: tenantDbName };
};
database.setMode = setMode;
module.exports = { default: database, setMode };
EOF

cat > "$DIR/models/IvrModel.js" <<'EOF'
/* Stub. Rows are set by the test. */
let rows = [];
const setRows = (next) => { rows = next; };
const initIvrModel = () => ({ findAll: async () => rows });
module.exports = { initIvrModel, setRows };
EOF

cat > "$DIR/models/IvrFilesModel.js" <<'EOF'
/* Stub greetings model: uuid -> filename. */
let byUuid = {};
const setRows = (next) => { byUuid = next; };
const initIvrFilesModel = () => ({
    findOne: async ({ where }) => byUuid[where.uuid] || null,
});
module.exports = { initIvrFilesModel, setRows, default: initIvrFilesModel };
EOF

cat > "$DIR/exceptions/HttpException.js" <<'EOF'
class HttpException extends Error {
    constructor(status, message) { super(message); this.status = status; }
}
module.exports = { HttpException };
EOF

# The target stand-in. The anchor line is byte-exact.
cat > "$DIR/repositories/IvrFilesRepository.js" <<'EOF'
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.IvrFilesRepository = void 0;
const database_1 = __importDefault(require("../config/database"));
const IvrFilesModel_1 = require("../models/IvrFilesModel");
const HttpException_1 = require("../exceptions/HttpException");
const IvrFilesRepository = {};
exports.IvrFilesRepository = IvrFilesRepository;

function __importDefault(mod) { return mod; }

IvrFilesRepository.greetingList = async (tenantDbName, caller) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    return [];
};

// A DEAD, COMMENTED-OUT COPY OF THE ANCHOR. It must never be counted or patched:
// IvrFilesRepository.deleteGreeting = async (tenantDbName, caller, greetingData) => {
//     return { old: true };
// };

IvrFilesRepository.deleteGreeting = async (tenantDbName, caller, greetingData) => {
    /* The ORIGINAL body. Ownership is the only question it asks -- that is the
       defect. It must survive the patch byte-identical. */
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    if (!sequelizeInstance) {
        throw new HttpException_1.HttpException(422, "Database connection not initialized.");
    }
    const Greeting = (0, IvrFilesModel_1.initIvrFilesModel)(sequelizeInstance);
    const row = await Greeting.findOne({ where: { uuid: greetingData.uuid } });
    if (!row) {
        throw new HttpException_1.HttpException(404, "Greeting not found.");
    }
    return { deleted: true, filename: row.filename };
};
EOF

node --check "$DIR/repositories/IvrFilesRepository.js"
