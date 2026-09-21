import { useMemo } from 'react';

import { Ic } from '@/components/mcm/icons';
import { getCountryName } from '@/lib/company-default-country';
import { dayWords, storedDay } from '@/lib/campaign-dates';
import { hasPacingControls } from '@/lib/campaign-dial-mode';
import { leadEditLock } from '@/lib/campaign-edit-locks';
import { useGetGroupList, useGetSite } from '@/hooks/common';
import { RETRY_PERIOD_TYPE } from '../add-edit-campaign/consts';
import { DIAL_METHOD_LABEL, fmt, num } from '../campaign-ui';
import CampaignSkillCoverageCard from './skill-coverage-card';
import { CONSENT_SETTING_STEP } from '@/lib/campaign-window';

/**
 * What this campaign is set to do, in two readable cards: how it dials, and
 * who it dials. Nothing here is editable — every field is a read-back of what
 * the wizard saved, and the one button opens that wizard.
 *
 * The Edit button obeys the same rule the campaign list does, and says why
 * when it cannot: a running campaign must be paused first (the server rebuilds
 * its lead assignments on save) and a finished one keeps what it called. The
 * rule itself is src/lib/campaign-edit-locks.ts.
 *
 * Below the two cards are the remaining settings the record page has always
 * shown — compliance, the outcome codes agents may pick, and the team's skill
 * coverage — so nothing that used to be on Configuration has gone away.
 */

const RETRY_UNIT_LABEL: Record<string, string> = {
  [RETRY_PERIOD_TYPE.MIN]: 'minutes',
  [RETRY_PERIOD_TYPE.HOUR]: 'hours',
  [RETRY_PERIOD_TYPE.DAY]: 'days',
};

const WRAPUP_WORDS: Record<string, string> = {
  OPTIONAL: 'optional',
  MANDATORY: 'required, no time limit',
  MANDATORY_TIMEOUT: 'required, moves on when time runs out',
  MANDATORY_FORCED_TIMEOUT: 'required, forced closed when time runs out',
  AGENT_REQUESTED: 'only when the agent asks',
};

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="kv">
    <span className="k">{label}</span>
    <span className="v">{children}</span>
  </div>
);

const Dash = () => <span style={{ color: 'var(--ink-4)' }}>—</span>;

const SettingsTab = ({
  campaign,
  campaignId,
  inventoryRows,
  onEdit,
  canEdit,
  editBlockedReason,
  history,
  leadDnc,
}: {
  campaign: any;
  campaignId: string;
  inventoryRows: any[];
  onEdit: () => void;
  canEdit: boolean;
  /** The sentence to show when Edit cannot be used; '' when it can. */
  editBlockedReason: string;
  history?: { daysOverCap?: number } | null;
  leadDnc: number;
}) => {
  const dialer = campaign?.dialerSetting || {};
  const mode = DIAL_METHOD_LABEL[campaign?.dialMethod] || '';
  const paced = hasPacingControls(campaign?.dialMethod);
  const isPredictive = String(campaign?.dialMethod).toUpperCase() === 'PREDICTIVE';
  const isInbound = String(campaign?.dialMethod).toUpperCase() === 'INBOUND';
  const callerIds: string[] = Array.isArray(campaign?.callerId) ? campaign.callerId : [];
  const dispositions: any[] = Array.isArray(campaign?.agentDisposition)
    ? campaign.agentDisposition
    : [];
  const targetAbandon = num(dialer?.target_abandon_rate ?? 3);

  const { data: siteRows = [] } = useGetSite();
  const { data: groupRows = [] } = useGetGroupList({ type: 'LEAD', generatedBy: null });

  const siteName = useMemo(() => {
    const match = (siteRows as any[]).find((site: any) => site?.uuid === campaign?.siteId);
    return match?.name || '';
  }, [siteRows, campaign?.siteId]);

  /* The campaign stores lead-group ids; the group list carries the names and
     how many leads each holds. A group the campaign points at that no longer
     exists is shown as such rather than dropped. */
  const leadGroups = useMemo(() => {
    const ids: string[] = (Array.isArray(campaign?.groupId) ? campaign.groupId : []).map(
      (group: any) => String(group?.value ?? group ?? ''),
    );
    return ids.filter(Boolean).map((id) => {
      const match = (groupRows as any[]).find((group: any) => String(group?._id) === id);
      return {
        id,
        name: match?.groupName || match?.name || '',
        count: num(match?.leadCount ?? match?.contactCount),
        known: Boolean(match),
      };
    });
  }, [campaign?.groupId, groupRows]);

  /* The name the carrier shows beside the outgoing number. It belongs to the
     number, not to the campaign, so it is read from the inventory. */
  const callerName = useMemo(() => {
    const first = String(callerIds[0] || '').replace(/\D/g, '');
    if (!first) return '';
    const row = (inventoryRows || []).find(
      (item: any) => String(item?.did_number || '').replace(/\D/g, '') === first,
    );
    return String(row?.did_name || '').trim();
  }, [callerIds, inventoryRows]);

  /* Why Edit is refused. The page works it out for the header button; the
     lead rule stands in when the page has nothing more specific to say. */
  const lock = leadEditLock(campaign?.campaignStatus, campaign?.dialMethod);
  const blockedSentence = editBlockedReason || lock.reason;

  return (
    <>
      <div className="grid2">
        {/* ── how it dials ──────────────────────────────────────────── */}
        <div className="panel-card">
          <div className="pc-head">
            <h3>Dialling</h3>
            <button
              type="button"
              className="btn primary sm pc-right"
              onClick={onEdit}
              title={
                canEdit
                  ? 'Open the campaign wizard'
                  : blockedSentence || 'This campaign cannot be edited right now'
              }
              style={canEdit ? undefined : { opacity: 0.45 }}
            >
              <Ic n="sliders" size={13} />
              Edit campaign
            </button>
          </div>
          <div className="pc-body tight">
            <Row label="Dialling mode">{mode || <Dash />}</Row>
            {paced ? (
              <>
                <Row label="Line ceiling">
                  {/* A campaign saved before ceilings became mandatory may still
                      carry 0. The engine treats that as the company ceiling, so
                      say so rather than "no ceiling", which is no longer true. */}
                  <span className="num">{num(dialer?.max_lines) || 'company ceiling'}</span>
                </Row>
                {isPredictive ? (
                  <>
                    <Row label="Calls per agent">
                      <span className="num">{num(dialer?.max_calls_per_agent) || 3}</span>
                    </Row>
                    <Row label="Dial ahead of the team">
                      {dialer?.dial_ahead ? (
                        <span className="tag pos">on</span>
                      ) : (
                        <span className="tag neu">off</span>
                      )}
                    </Row>
                    <Row label="Least agents before dialling ahead">
                      <span className="num">{num(dialer?.min_agents_for_predictive) || '—'}</span>
                    </Row>
                  </>
                ) : null}
                <Row label="Abandon rate cap">
                  <span className="num">{targetAbandon}%</span>
                </Row>
              </>
            ) : (
              <Row label="Pacing">
                <span className="src">
                  {isInbound
                    ? 'nothing is dialled out — customers call the number'
                    : 'agents place each call themselves, so there is no pacing to set'}
                </span>
              </Row>
            )}
            <Row label="Attempts per contact">
              <span className="num">{num(dialer?.max_attempt_per_record) || <Dash />}</span>
            </Row>
            <Row label="Wait between attempts">
              <span className="num">
                {dialer?.default_retry_period
                  ? `${dialer.default_retry_period} ${
                      RETRY_UNIT_LABEL[
                        dialer?.default_retry_period_type?.value ||
                          dialer?.default_retry_period_type
                      ] || ''
                    }`
                  : '—'}
              </span>
            </Row>
            <Row label="Caller ID">
              {callerIds.length ? (
                <span className="num">
                  {String(callerIds[0]).startsWith('+') ? callerIds[0] : `+${callerIds[0]}`}
                  {callerIds.length > 1 ? ` +${callerIds.length - 1} more` : ''}
                  {campaign?.rotateCallerId ? ' · rotating' : ''}
                </span>
              ) : (
                <Dash />
              )}
            </Row>
            <Row label="Caller name">{callerName || <Dash />}</Row>
            <Row label="Ring the contact for">
              <span className="num">
                {num(dialer?.max_ring_time) ? `${num(dialer.max_ring_time)}s` : '—'}
              </span>
            </Row>
            <Row label="Ring the agent for">
              <span className="num">
                {num(dialer?.ringing_agent_time) ? `${num(dialer.ringing_agent_time)}s` : '—'}
              </span>
            </Row>
            {String(campaign?.dialMethod).toUpperCase() === 'PREVIEW' ? (
              <Row label="Preview time">
                <span className="num">
                  {num(dialer?.preview_time) ? `${num(dialer.preview_time)}s` : 'no limit'}
                </span>
              </Row>
            ) : null}
            <Row label="Wrap-up">
              <span className="num">
                {num(dialer?.wrapup_time) ? `${num(dialer.wrapup_time)}s` : '—'}{' '}
                <span className="src">
                  {WRAPUP_WORDS[String(dialer?.wrapup_mode || '').toUpperCase()] || ''}
                </span>
              </span>
            </Row>
            <Row label="Wait after wrap-up">
              <span className="num">
                {num(dialer?.wait_after_call) ? `${num(dialer.wait_after_call)}s` : '—'}
              </span>
            </Row>
            <Row label="Contacts held per agent">
              <span className="num">{num(dialer?.agent_contact_limit) || <Dash />}</span>
            </Row>
            {/* It IS enforced: the switch's detector logs a verdict and the
                engine writes a MACHINE outcome from it (proven on live calls,
                15 Sep 2026). The old "not enforced yet" tag was stale. What
                each answer costs the campaign is on the Settings step. */}
            <Row label="Screen out answering machines">
              {dialer?.answering_detection_machine?.enabled ||
              dialer?.answering_detection_machine?.enable ? (
                <span className="tag warn" title="Machines are caught before they reach an agent. Everyone who answers waits about 4.4 seconds for an agent while the switch listens.">
                  on · answer takes ~4.4s
                </span>
              ) : (
                <span className="tag pos" title="Agents hear an answering machine themselves and hang up. Whoever answers reaches an agent in about 0.9 seconds.">
                  off · answer takes ~0.9s
                </span>
              )}
            </Row>
          </div>
          {!canEdit && blockedSentence ? (
            <div className="pc-foot">{blockedSentence}</div>
          ) : null}
        </div>

        {/* ── who it dials ──────────────────────────────────────────── */}
        <div className="panel-card">
          <div className="pc-head">
            <h3>Targets</h3>
          </div>
          <div className="pc-body tight">
            <Row label="Site">{siteName || (campaign?.siteId ? campaign.siteId : <Dash />)}</Row>
            <Row label="Queue">
              {campaign?.queue ? (
                <>
                  {campaign.queue}
                  {campaign?.queue_extension ? (
                    <span className="src num"> · {campaign.queue_extension}</span>
                  ) : null}
                </>
              ) : (
                <Dash />
              )}
            </Row>
            <Row label="Call script">
              {campaign?.agentScripting ? (
                campaign?.script?.label || campaign?.script?.value || campaign?.script ? (
                  <>{campaign?.script?.label || 'One script attached'}</>
                ) : (
                  <span className="tag warn">on, but no script chosen</span>
                )
              ) : (
                <span className="tag neu">agents work without a script</span>
              )}
            </Row>
            <Row label="Lead groups">
              {leadGroups.length ? (
                <span className="num">
                  {leadGroups.length} group{leadGroups.length === 1 ? '' : 's'}
                </span>
              ) : (
                <span className="tag warn">none</span>
              )}
            </Row>
            <Row label="On the do-not-call list">
              <span className="num">{fmt(leadDnc)}</span>
            </Row>
            <Row label="Country being called">
              {getCountryName(campaign?.country) || (
                <span className="src">not set — the safest common rule applies</span>
              )}
            </Row>
            <Row label="Calling window">
              <span className="num">
                {dayWords(storedDay(campaign?.startDate, campaign?.timezone)) || '—'}
                {' – '}
                {dayWords(storedDay(campaign?.endDate, campaign?.timezone)) || '—'}
              </span>
            </Row>
            <Row label="Campaign timezone">{campaign?.timezone || <Dash />}</Row>
            <Row label="Agents may skip a contact">
              {campaign?.allowSkipping ? (
                <span className="tag pos">yes</span>
              ) : (
                <span className="tag neu">no</span>
              )}
            </Row>
            <Row label="Only dial contacts with consent">
              {campaign?.require_consent ? (
                <span className="tag pos">on</span>
              ) : (
                <span className="tag neu">off</span>
              )}
            </Row>
            {/* What the switch costs when it is on and nothing carries consent:
                agents are offered nothing at all, which on 13 Sep read to the
                owner as a broken dialler. Said here as well as on the agent
                screen, in the same words. */}
            {campaign?.require_consent ? (
              <p style={{ fontSize: 11.5, color: 'var(--ink-3)', lineHeight: 1.45, margin: '2px 0 0' }}>
                A contact with no consent recorded is never offered. If none of this campaign's
                contacts has it, agents are offered nothing. Turn it off on {CONSENT_SETTING_STEP},
                or upload contacts with consent recorded.
              </p>
            ) : null}
          </div>
          {leadGroups.length ? (
            <div className="pc-foot">
              {leadGroups.map((group) => (
                <span className={`tag ${group.known ? 'acc' : 'warn'}`} key={group.id}>
                  {group.known ? group.name || 'Unnamed group' : 'A group that no longer exists'}
                  {group.known && group.count ? (
                    <span className="num"> · {fmt(group.count)}</span>
                  ) : null}
                </span>
              ))}
            </div>
          ) : null}
          {!isInbound ? (
            <div className="pc-foot">
              A contact is dialled only when two windows are open: this campaign&rsquo;s calling
              hours, in {campaign?.timezone || 'its own timezone'}, and the hours{' '}
              {getCountryName(campaign?.country) || 'the country being called'} allows, measured in
              that contact&rsquo;s own local time.
            </div>
          ) : null}
        </div>

        {/* ── everything Configuration used to hold ─────────────────── */}
        <div className="panel-card">
          <div className="pc-head">
            <h3>Compliance</h3>
          </div>
          <div className="pc-body tight">
            <Row label="Rotate caller ID">
              {campaign?.rotateCallerId ? (
                <span className="tag pos">on</span>
              ) : (
                <span className="tag neu">off</span>
              )}
            </Row>
            {paced ? (
              <>
                <Row label="Abandon cap">
                  <span className="num">{targetAbandon}%</span>
                </Row>
                <Row label="Counts as abandoned after">
                  <span className="num">
                    {num(dialer?.compliance_abandon_seconds ?? 2)}s waiting
                  </span>
                </Row>
                <Row label="Days over the cap in this run">
                  <span className={`v num${num(history?.daysOverCap) ? ' warnv' : ''}`}>
                    {fmt(history?.daysOverCap)}
                  </span>
                </Row>
              </>
            ) : null}
            <Row label="Message when no agent is free">
              {campaign?.greetings?.no_agent_available?.enabled ||
              campaign?.settings?.media?.no_agent_available?.enabled ? (
                <span className="tag pos">set</span>
              ) : (
                <span className="tag neu">none</span>
              )}
            </Row>
            <Row label="Call recording announcement">
              <span className="src">set on the queue, not the campaign</span>
            </Row>
          </div>
        </div>

        <div className="panel-card">
          <div className="pc-head">
            <h3>Outcome codes</h3>
            <span className="tag neu num">{dispositions.length}</span>
          </div>
          {dispositions.length ? (
            <div className="pc-body tight" style={{ maxHeight: 300, overflowY: 'auto' }}>
              {dispositions.map((item: any, index: number) => (
                <div className="kv" key={item?._id || index}>
                  <span className="k">{item?.disposition?.name || item?.name || 'Unnamed'}</span>
                  <span className="v" style={{ color: 'var(--ink-3)', fontWeight: 600 }}>
                    {item?.disposition?.description || ''}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty">
              <Ic n="list" />
              <b>No outcome codes set</b>
              <p>Agents need at least one code before the campaign can run.</p>
            </div>
          )}
          <div className="pc-foot">How often each one was used is on Overview.</div>
        </div>

        <CampaignSkillCoverageCard campaignId={campaignId} />
      </div>
    </>
  );
};

export default SettingsTab;
