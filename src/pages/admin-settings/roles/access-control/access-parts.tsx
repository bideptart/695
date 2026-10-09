/* The pieces the five access screens share — How access works, Admin scope,
 * the reference table, Authentication and Default permissions — in the look of
 * the owner's prototype (9 Oct 2026): a padded card with an icon heading, a
 * sentence, rows of label + control, and an optional strip along the bottom for
 * the card's warning.
 *
 * Presentation only. Every sentence about the server still comes from
 * lib/server-enforcement-truth.ts; `EnforcementNote` only lays that sentence
 * out the way the prototype does (one line per kind of answer), it never words
 * it.
 */

import type { ReactNode } from 'react';
import { Info } from 'lucide-react';

import { PkSoon } from '@/components/mcm/people-kit';
import './access-screens.css';

export type PaxBadge = 'soon' | 'active' | null | undefined;

/** The badge beside a card or row title. "Coming soon" is only ever used where
    today's screen already said the thing is not active. */
export const PaxBadgeChip = ({ badge }: { badge: PaxBadge }) =>
  badge === 'soon' ? <PkSoon /> : badge === 'active' ? <span className="pk-tag ok pax-active">Active</span> : null;

export const PaxCard = ({
  icon,
  title,
  badge,
  sub,
  aside,
  children,
  foot,
  footTone = 'warn',
  testId,
  labelledBy,
}: {
  icon?: ReactNode;
  /** Optional: a card that only continues the one above it has no heading. */
  title?: ReactNode;
  badge?: PaxBadge;
  sub?: ReactNode;
  /** A button on the right of the heading (Save, See the full table). */
  aside?: ReactNode;
  children?: ReactNode;
  /** The strip along the bottom: the card's caution, full width. */
  foot?: ReactNode;
  footTone?: 'warn' | 'plain';
  testId?: string;
  labelledBy?: string;
}) => (
  <section className="pk-card pax-card" data-testid={testId} aria-labelledby={labelledBy}>
    <div className="pax-card-body">
      {title ? (
        <div className="pax-card-h">
          <div className="pax-card-title">
            {icon}
            <h3 id={labelledBy}>
              {title}
              <PaxBadgeChip badge={badge} />
            </h3>
          </div>
          {aside ? <div className="pax-card-aside">{aside}</div> : null}
        </div>
      ) : null}
      {sub ? <p className="pax-card-sub">{sub}</p> : null}
      {children ? <div className="pax-rows">{children}</div> : null}
    </div>
    {foot ? (
      <div className={`pax-foot ${footTone}`} role="note">
        {foot}
      </div>
    ) : null}
  </section>
);

/** One row: a bold label, a muted line under it, a control on the right, and
    anything that opens beneath it (an editor) as children. */
export const PaxRow = ({
  label,
  badge,
  desc,
  control,
  children,
  testId,
}: {
  label: ReactNode;
  badge?: PaxBadge;
  desc?: ReactNode;
  control?: ReactNode;
  children?: ReactNode;
  testId?: string;
}) => (
  <div className="pax-row" data-testid={testId}>
    <div className="pax-row-main">
      <div className="pax-row-text">
        <b>
          {label}
          <PaxBadgeChip badge={badge} />
        </b>
        {desc ? <div className="pax-row-d">{desc}</div> : null}
      </div>
      {control ? <div className="pax-row-ctl">{control}</div> : null}
    </div>
    {children ? <div className="pax-row-more">{children}</div> : null}
  </div>
);

/* ---- The enforcement sentence, one line per kind of answer ---------------- */

const LIST_LEADS = ['Refused by', 'Refused on some', 'Recorded but', 'Not guarded'];

/* The module writes the words it needs read in capitals ("WRITE DOWN", "NOT")
   because it is plain text. On screen those become bold, in ordinary case, as
   the prototype has them. */
const withEmphasis = (text: string): ReactNode[] =>
  text.split(/\b([A-Z]{2,}(?: [A-Z]{2,})*)\b/).map((part, index) =>
    index % 2 === 1 ? <b key={index}>{part.toLowerCase()}</b> : part,
  );

/** "Refused by the server today: Call recordings." → the areas in bold. */
const listLine = (sentence: string, key: number) => {
  const at = sentence.lastIndexOf(': ');
  if (at < 0) return <p key={key}>{withEmphasis(sentence)}</p>;
  const areas = sentence.slice(at + 2).replace(/\.$/, '');
  return (
    <p key={key}>
      {withEmphasis(sentence.slice(0, at + 1))} <b>{areas}</b>.
    </p>
  );
};

/**
 * PERMISSIONS_ARE_CHECKED_NOTE, laid out as the prototype lays it out: the
 * opening reading, then one line per kind of answer with the areas in bold,
 * then the closing caution. `tail` is the screen's own last sentence.
 *
 * The note is split, never rewritten: every word on screen is the module's.
 */
export const EnforcementNote = ({ note, tail, testId }: { note: string; tail?: ReactNode; testId?: string }) => {
  const sentences = note.split(/(?<=\.)\s+(?=[A-Z])/);
  const firstList = sentences.findIndex((s) => LIST_LEADS.some((lead) => s.startsWith(lead)));
  let lastList = -1;
  sentences.forEach((s, i) => {
    if (LIST_LEADS.some((lead) => s.startsWith(lead))) lastList = i;
  });
  const intro = firstList < 0 ? sentences : sentences.slice(0, firstList);
  const list = firstList < 0 ? [] : sentences.slice(firstList, lastList + 1);
  const rest = firstList < 0 ? [] : sentences.slice(lastList + 1);

  return (
    <div className="pk-note ok pax-enforce" role="note" data-testid={testId}>
      <Info aria-hidden="true" />
      <div>
        <p>{withEmphasis(intro.join(' '))}</p>
        {list.length ? <div className="pax-enforce-list">{list.map(listLine)}</div> : null}
        {rest.length || tail ? (
          <p>
            {withEmphasis(rest.join(' '))}
            {tail ? <> {tail}</> : null}
          </p>
        ) : null}
      </div>
    </div>
  );
};
