"use strict";

const fs = require("fs");
const path = require("path");

function walkModelFiles(dir) {
  let files = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      if (entry.name === "request") {
        continue;
      }
      files = files.concat(walkModelFiles(fullPath));
      continue;
    }

    if (
      entry.isFile() &&
      fullPath.endsWith(".ts") &&
      !fullPath.endsWith(".d.ts") &&
      path.basename(fullPath) !== "index.ts"
    ) {
      files.push(fullPath);
    }
  }

  return files;
}

function registerTypeScriptRuntime() {
  require("ts-node/register");
  require("tsconfig-paths/register");
}

function loadAllModels(projectRoot, sequelize) {
  const modelsDir = path.join(projectRoot, "src", "models");
  const modelFiles = walkModelFiles(modelsDir).sort();

  for (const file of modelFiles) {
    const mod = require(file);
    if (mod && typeof mod.defineTimezoneModel === "function") {
      mod.defineTimezoneModel(sequelize);
    }
  }

  const dependenciesIndex = path.join(modelsDir, "Dependencies", "index.ts");
  if (fs.existsSync(dependenciesIndex)) {
    require(dependenciesIndex);
  }
}

async function syncModelByTable(tableName) {
  registerTypeScriptRuntime();

  const projectRoot = process.cwd();
  const { sequelize } = require(path.join(projectRoot, "src", "config", "database.ts"));

  loadAllModels(projectRoot, sequelize);

  const model = Object.values(sequelize.models).find((item) => {
    const resolved = item.getTableName();
    const currentTableName = typeof resolved === "string" ? resolved : resolved?.tableName;
    return currentTableName === tableName;
  });

  if (!model) {
    throw new Error("Model not found for table: " + tableName);
  }

  await model.sync({ alter: true });
}

module.exports = {
  syncModelByTable,
};
