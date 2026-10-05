/* Bundles one source module with esbuild and hands back what it exports.
 *
 *   const stock = require('./bundle-source.cjs')('src/components/DIDInventory/stock.ts');
 *
 * The older tests in this directory run against `.build.cjs` files that were
 * bundled once and committed, so they keep passing whatever happens to the
 * source. The tests that use this helper bundle the source as it is now, every
 * time they run - a test of the code, not of a copy of it.
 *
 * Only for modules with no React and no I/O.
 */
const path = require('path');
const Module = require('module');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');

module.exports = (entry) => {
  const file = path.resolve(root, entry);
  const built = esbuild.buildSync({
    entryPoints: [file],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    write: false,
    logLevel: 'silent',
    alias: { '@': path.join(root, 'src') },
  });
  const loaded = new Module(file, module);
  loaded.filename = `${file}.bundled.cjs`;
  loaded.paths = Module._nodeModulePaths(root);
  loaded._compile(built.outputFiles[0].text, loaded.filename);
  return loaded.exports;
};
