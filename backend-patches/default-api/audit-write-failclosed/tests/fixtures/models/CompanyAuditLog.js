"use strict";
// Controllable fake Sequelize model. Failure mode is read from env so a child
// process can be started with the shape it needs (this harness always runs
// each scenario in its own process - see tests/lib/harness.cjs).
let createCalls = 0;
function create(row) {
    createCalls += 1;
    if (process.env.MCM_TEST_MODEL_FAIL === "1") {
        const error = new Error(process.env.MCM_TEST_MODEL_ERROR_MESSAGE || "simulated insert failure");
        error.code = process.env.MCM_TEST_MODEL_ERROR_CODE || "ER_DATA_TOO_LONG";
        return Promise.reject(error);
    }
    return Promise.resolve(Object.assign({}, row));
}
module.exports = {
    __esModule: true,
    default: { create },
    __callCount: () => createCalls,
};
