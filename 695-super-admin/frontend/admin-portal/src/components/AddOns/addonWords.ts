/* What the Add-ons list says beyond lib/addonState: the figures an add-on
 * grants, in one short line, and its reach over the plans as parts that can
 * each be drawn in their own colour.
 *
 * Nothing here is made up: a grant that is not set says "not set", and the
 * reach is planCountsOf's own counts and words.
 *
 * No React and no I/O (tests/addon-words-test.cjs).
 */
import { fieldsFor, readGrants, type Grants } from "../../lib/addonGrants";
import { planCountsOf } from "../../lib/addonState";

const count = (value: number) => value.toLocaleString("en-US");

/* How each named figure is said in a row. */
const SHORT: Record<string, { set: (value: number) => string; notSet: string }> = {
  fax_included_pages: { set: (value) => `${count(value)} ${value === 1 ? "page" : "pages"} / line`, notSet: "pages included: not set" },
  fax_max_pages_per_fax: { set: (value) => `${count(value)} per fax`, notSet: "per fax: not set" },
  intl_pool_minutes: { set: (value) => `${count(value)} min / seat`, notSet: "minutes: not set" },
};

export interface GrantsLine {
  /** "1,000 pages / line · 100 per fax"; null for an add-on that grants no named figure. */
  text: string | null;
  /** Whether some figure it should grant is not set. */
  missing: boolean;
  /** The full labels, for the tooltip. */
  title: string | null;
}

export const grantsLineOf = (row: unknown): GrantsLine => {
  const source = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
  const read = readGrants(source.grants);
  if (!read.ok) return { text: "Grants could not be read", missing: true, title: read.error };
  const grants: Grants | null = read.grants;
  const fields = fieldsFor(source.addon_key, grants);
  if (!fields.length) return { text: null, missing: false, title: null };
  const parts = fields.map((field) => {
    const said = SHORT[field.key];
    const value = grants && field.key in grants ? grants[field.key] : null;
    return {
      text: value === null ? (said ? said.notSet : `${field.label}: not set`) : said ? said.set(value) : `${count(value)} ${field.unit}`,
      missing: value === null,
      title: `${field.label}: ${value === null ? `not set. ${field.whenNotSet}` : `${count(value)} ${field.unit}${field.noteFor?.(value) ? ` - ${field.noteFor(value)}` : ""}`}`,
    };
  });
  return { text: parts.map((part) => part.text).join(" · "), missing: parts.some((part) => part.missing), title: parts.map((part) => part.title).join("\n") };
};

export type ReachTone = "included" | "own" | "addon" | "off" | "none";

export interface ReachPart {
  text: string;
  tone: ReachTone;
}

/** planCountsOf's words, each part on its own: "1 included", "1 own price", "2 at its own price", "1 not sold". */
export const reachOf = (row: unknown, planUuids: readonly string[] | null): { parts: ReachPart[]; text: string } => {
  const counts = planCountsOf(row, planUuids);
  const parts: ReachPart[] = [];
  if (counts.included) parts.push({ text: `${counts.included} included`, tone: "included" });
  if (counts.ownPrice) parts.push({ text: `${counts.ownPrice} own price`, tone: "own" });
  if (counts.atAddonPrice) parts.push({ text: `${counts.atAddonPrice} at its own price`, tone: "addon" });
  if (counts.notSold) parts.push({ text: `${counts.notSold} not sold`, tone: "off" });
  if (counts.atAddonPrice === null) parts.push({ text: parts.length ? "every other plan at its own price" : "Every plan, at its own price", tone: "addon" });
  if (!parts.length) parts.push({ text: "No plan", tone: "none" });
  return { parts, text: counts.text };
};
