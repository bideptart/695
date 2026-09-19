"use strict";
const fs = require("node:fs");
const path = require("node:path");
const ts = require(path.join(process.env.API_SOURCE, "node_modules/typescript"));
const [, , input, output] = process.argv;
const result = ts.transpileModule(fs.readFileSync(input, "utf8"), {
    fileName: input,
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
});
const errors = (result.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
if (errors.length) throw new Error(errors.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n")).join("\n"));
fs.writeFileSync(output, result.outputText);
