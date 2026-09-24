"use strict";
// ensureTable() only ever calls sequelize.query(CREATE_TABLE_SQL); resolve it.
module.exports = { sequelize: { query: () => Promise.resolve() } };
