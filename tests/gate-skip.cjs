/* One way to say "this suite could not run here", loudly and countably.
 *
 * A suite that cannot run has NOT passed. Exiting 0 with a console line is how
 * a gate goes green on a machine where half of it never ran. So a declared skip
 * exits 77, `scripts/test-core-regressions.mjs` counts every 77 and prints the
 * reasons in its closing summary, and any OTHER non-zero still fails the gate.
 *
 * 77 is the GNU automake convention for "skipped", chosen so a human reading a
 * CI log can look it up rather than guess.
 */

const GATE_SKIP_CODE = 77;

/** Print the reason on stdout AND stderr, then exit 77. Never returns. */
function skipGate(reason) {
  const line = `GATE SKIP: ${reason}`;
  console.log(line);
  console.error(line);
  process.exit(GATE_SKIP_CODE);
}

module.exports = { GATE_SKIP_CODE, skipGate };
