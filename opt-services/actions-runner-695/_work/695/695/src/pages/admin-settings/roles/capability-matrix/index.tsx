/* What each kind of person can do — the whole access model on one page.
 *
 * Before this existed, the only way to find out what a role meant was to open it
 * and read a hundred and forty tick boxes, which tells you what a role holds but
 * never why. An administrator deciding who should be what needs the opposite:
 * the shape first, the tick boxes later.
 *
 * So this page is a table. Down the side, every capability in the product,
 * grouped by the part of the product it belongs to. Across the top, the six
 * kinds of person. Every cell is a yes or a no. Above it are the five principles
 * that decide which cell gets which, because the principles are the part worth
 * remembering — somebody who has read those five lines can work out the answer
 * for a capability that is not on the table yet.
 *
 * The table is generated from the same rules the default permissions are
 * generated from. A table typed out by hand beside the rules would start correct
 * and drift within a month, and then this page would be confidently explaining a
 * model nobody was using.
 *
 * It describes the model, so it saves nothing and has no buttons. What it says
 * about enforcement is on the card, and it comes from one place —
 * `lib/server-enforcement-truth.ts` — so this screen, Default permissions and
 * Admin scope cannot describe the same server three different ways. They did:
 * this page used to say the platform does not check these permissions when it
 * answers a request, and it does.
 */

import { Fragment, useMemo, useState } from 'react';
import { Check, ChevronRight, LayoutGrid, Minus, Users, Workflow } from 'lucide-react';

import { PkHead, PkPage } from '@/components/mcm/people-kit';
import { PERMISSIONS_ARE_CHECKED_NOTE } from '@/lib/server-enforcement-truth';
import { AreaNav } from '@/pages/admin-settings/roles/area-nav';
import { EnforcementNote, PaxCard, PaxRow } from '@/pages/admin-settings/roles/access-control/access-parts';
import {
  PRINCIPLES,
  SCOPE_LABEL,
  TIER_ORDER,
  capabilityMatrix,
  tierInfo,
} from '@/lib/role-permission-defaults';

/* A yes and a no, told apart by shape as well as by colour — a table read at a
   glance by somebody who cannot distinguish green from grey still has to work. */
/* The row's reason. A tooltip on hover, as in the prototype — and, because a
   tooltip alone hid it from anybody on a keyboard or a touch screen (it used to
   be printed under the name), the name is also a button that shows it. */
const CapabilityName = ({ title, why }: { title: string; why: string }) => {
  const [open, setOpen] = useState(false);
  return (
    <th scope="row" className="pax-cap" title={why}>
      <button
        type="button"
        className="pax-cap-btn"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <ChevronRight aria-hidden="true" className={open ? 'is-open' : ''} />
        {title}
      </button>
      {open ? <span className="pax-cap-why">{why}</span> : <span className="sr-only"> — {why}</span>}
    </th>
  );
};

const Cell = ({ allowed, label }: { allowed: boolean; label: string }) => (
  <td>
    <span className={allowed ? 'pax-yes' : 'pax-no'} title={label}>
      {allowed ? <Check aria-hidden="true" /> : <Minus aria-hidden="true" />}
      <span className="sr-only">{label}</span>
    </span>
  </td>
);

const CapabilityMatrixPage = () => {
  const sections = useMemo(() => capabilityMatrix(), []);
  const tiers = useMemo(() => TIER_ORDER.map((tier) => tierInfo(tier)), []);

  return (
    <PkPage testId="capability-matrix-page">
      <PkHead
        eyebrow="People"
        title="What each role can do"
        sub="Every capability in the product, and which kind of person gets it. Read the five principles above the table and the rest follows from them."
        actions={<AreaNav current="/admin-settings/capability-matrix" />}
      />

      <PaxCard
        icon={<Workflow aria-hidden="true" />}
        title="The five things that decide the split"
        sub="Run these five questions over any capability, in this order, and the answer is the row in the table below. They matter more than the table: a capability added next year can be placed with them."
      >
        {PRINCIPLES.map((principle, index) => (
          <PaxRow
            key={principle.id}
            label={`${index + 1}. ${principle.title}`}
            desc={principle.statement}
          />
        ))}
      </PaxCard>

      <PaxCard
        icon={<Users aria-hidden="true" />}
        title="The six kinds of person"
        sub="Each one is named after how far it reaches, not after how senior anybody is. A Group admin is not a junior administrator — they are an administrator of one group."
        /* No badge. This card explains a model and saves nothing, so it makes
           no claim about itself either way — "In this app only" was the badge
           here, and it read as a claim that none of this reaches the server. */
        foot="This table is the model rather than a report on your company. What your own roles hold is on the Roles screen."
        footTone="plain"
      >
        {tiers.map((tier) => (
          <PaxRow
            key={tier.tier}
            label={tier.label}
            desc={
              <>
                <strong>Reaches: {SCOPE_LABEL[tier.scope].toLowerCase()}.</strong>{' '}
                {tier.description} {tier.boundary}
                {tier.scope === 'location' || tier.scope === 'department' ? (
                  <>
                    {' '}
                    Which {tier.scope === 'location' ? 'locations' : 'groups'} is not stored yet, so
                    today this reaches all of them.
                  </>
                ) : null}
              </>
            }
          />
        ))}
      </PaxCard>

      {/* PE-7. This card carried "In this app only", which says nothing checks
          these further down. The server checks them. The measured reading, with
          its date and its control, is in lib/server-enforcement-truth.ts and is
          the note under the table. */}
      <section className="pk-card pax-card" aria-labelledby="pax-matrix-h">
        <div className="pk-card-h">
          <LayoutGrid aria-hidden="true" />
          <h3 id="pax-matrix-h">Capability by role</h3>
          <span className="pk-tag ok">Active</span>
        </div>
        <p className="pax-card-sub pax-matrix-sub">
          A tick means this kind of person gets it by default. A dash means it is held back on
          purpose — hover any row heading for the reason.
        </p>
        {/* Wide on purpose: seven columns do not fold onto a phone, so the
            table scrolls inside its own box rather than the whole page moving
            sideways underneath the reader. */}
        <div className="pk-tblwrap pax-matrix-wrap" tabIndex={0} aria-label="Capability by role, scrolls sideways">
          <table className="pax-matrix">
            <thead>
              <tr>
                <th scope="col">Capability</th>
                {tiers.map((tier) => (
                  <th key={tier.tier} scope="col" title={tier.description}>
                    <span className="pax-rname">{tier.label}</span>
                    <span className="pax-rkey">{SCOPE_LABEL[tier.scope]}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sections.map((section) => (
                <Fragment key={section.area}>
                  <tr className="pax-grp">
                    <td colSpan={tiers.length + 1} title={section.blurb}>
                      {section.title}
                      <span className="sr-only"> — {section.blurb}</span>
                    </td>
                  </tr>
                  {section.rows.map((row) => (
                    <tr key={row.rule.id}>
                      <CapabilityName title={row.rule.title} why={row.rule.why} />
                      {row.cells.map((cell) => (
                        <Cell
                          key={cell.tier}
                          allowed={cell.allowed}
                          label={`${tierInfo(cell.tier).label}: ${cell.allowed ? 'yes' : 'no'}`}
                        />
                      ))}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <EnforcementNote
        note={PERMISSIONS_ARE_CHECKED_NOTE}
        tail="This table is the model rather than a report on your company: what your own roles actually hold is on the Roles screen, and Default permissions shows how far each one has drifted from this."
      />
    </PkPage>
  );
};

export default CapabilityMatrixPage;
