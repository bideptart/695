/* Does one installed file's every require resolve, and every symbol exist?
 *
 * Shared by install-resolves.test.cjs and run as a child process for the
 * mutants. It has to be runnable in a FRESH process because the live tree
 * registers mongoose models on a process-wide singleton: loading the same
 * model file from a second copy of the tree throws "Cannot overwrite `Agent`
 * model once compiled", which is mongoose complaining, not a real fault.
 *
 *     node check-requires.cjs <dist-root> <file.js>
 *
 * Exit 0 if the file's requires and symbols are all there, 1 with the reason
 * on stdout otherwise.
 */

const fs = require("fs");
const path = require("path");

/** `var import_X = __toESM(require("spec"));` and the plain form. */
function bindingsOf(code) {
    const out = [];
    const re = /var\s+(\w+)\s*=\s*(?:__toESM\(\s*)?require\((["'])([^"']+)\2\)/g;
    for (const match of code.matchAll(re)) {
        out.push({ binding: match[1], specifier: match[3], viaToESM: match[0].includes("__toESM") });
    }
    return out;
}

/** Every `import_X.name` the file goes on to use, and whether it CALLS it. */
function usesOf(code, binding) {
    const uses = new Map();
    for (const match of code.matchAll(new RegExp(`${binding}\\.(\\w+)`, "g"))) {
        const name = match[1];
        const tail = code.slice(match.index + match[0].length, match.index + match[0].length + 2);
        const called = tail.startsWith("(")
            || code.includes(`(0, ${binding}.${name})(`)
            || code.includes(`new ${binding}.${name}(`);
        uses.set(name, (uses.get(name) || false) || called);
    }
    return uses;
}

/** Throws with the reason on the first problem. Returns what it looked at. */
function checkFile(root, file) {
    const code = fs.readFileSync(path.join(root, file), "utf8");
    let specifiers = 0;
    let symbols = 0;

    for (const { binding, specifier, viaToESM } of bindingsOf(code)) {
        let resolved;
        try {
            resolved = specifier.startsWith(".")
                ? require.resolve(path.resolve(path.dirname(path.join(root, file)), specifier))
                : require.resolve(specifier, { paths: [path.join(root, "node_modules")] });
        } catch {
            throw new Error(`${file}: require("${specifier}") resolves to nothing`);
        }
        specifiers += 1;

        const mod = require(resolved);
        for (const [name, called] of usesOf(code, binding)) {
            /* `.default` on a module that is not an ES module is synthesised by
               esbuild's __toESM out of module.exports, which is exactly what
               the importer wanted. Anything else has to really be exported. */
            const synthesised = name === "default" && viaToESM && !(mod && mod.__esModule);
            if (!synthesised && !(mod && Object.prototype.hasOwnProperty.call(mod, name))) {
                throw new Error(`${file}: require("${specifier}") has no export "${name}"`);
            }
            if (called) {
                const value = synthesised ? mod : mod[name];
                if (typeof value !== "function") {
                    throw new Error(`${file}: calls ${specifier}.${name}, which is a ${typeof value}`);
                }
            }
            symbols += 1;
        }
    }
    return { specifiers, symbols };
}

module.exports = { checkFile, bindingsOf, usesOf };

if (require.main === module) {
    try {
        const counted = checkFile(process.argv[2], process.argv[3]);
        console.log(`ok ${counted.specifiers} ${counted.symbols}`);
        process.exit(0);
    } catch (error) {
        console.log(String((error && error.message) || error));
        process.exit(1);
    }
}
