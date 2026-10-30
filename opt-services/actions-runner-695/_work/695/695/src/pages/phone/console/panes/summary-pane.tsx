import type { DialpadSession } from '@/context/dialpad-context';
import { Ic } from '../icons';
import { CHECKLIST, sentimentColor, type ConsoleTurn } from '../copilot-adapter';
import { sentimentSeries } from '../live-summary-card';
import type { ConsoleCallState } from '../use-console-call';
import type { ConsoleCallRow } from '../call-list-column';
import { DEMO_ENABLED, demoRecap } from '../demo-data';
import DemoChip from './demo-chip';

/**
 * Summary — the post-call recap, laid out as in the artifact.
 *
 * If the speech service returned summary turns for the call, those are the
 * recap and are labelled as platform output. There is no service that writes
 * the structured recap the artifact shows (reason / what happened / outcome /
 * action items), so that shape is filled with demo content behind a chip.
 *
 * The stats block is a mix: talk ratio and the checklist are genuinely measured
 * from the transcript in this browser; CSAT and auto-QA have no model and are
 * demo.
 */
const SummaryPane = ({
  state,
  session,
  turns,
  sentiment,
  talk,
  checklist,
  selectedCall,
}: {
  state: ConsoleCallState;
  session: DialpadSession | null;
  turns: ConsoleTurn[];
  sentiment: number;
  talk: number;
  checklist: boolean[];
  selectedCall?: ConsoleCallRow | null;
}) => {
  const summaries = turns.filter((t) => t.isSummary);
  const number = session?.remoteNumber || selectedCall?.number || '';

  if (state === 'active') {
    return (
      <div className="pscroll">
        <div className="empty">
          <Ic n="clock" size={32} />
          <p>
            The recap appears when the call ends. Everything it will use is streaming into the{' '}
            <strong style={{ color: 'var(--ai-ink)' }}>Copilot</strong> tab now.
          </p>
        </div>
      </div>
    );
  }

  if (!number) {
    return (
      <div className="pscroll">
        <div className="empty">
          <Ic n="spark" size={30} fill />
          <p>Pick a call on the left, or finish one, to read its recap.</p>
        </div>
      </div>
    );
  }

  const recap = DEMO_ENABLED ? demoRecap(number) : null;
  const measured = turns.length > 0;

  return (
    <div className="pscroll">
      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        <span className="eyebrow">Call recap</span>
        {summaries.length ? (
          <span className="tag ai">
            <Ic n="spark" size={9} fill /> Speech service
          </span>
        ) : DEMO_ENABLED ? (
          <DemoChip />
        ) : (
          <span className="src">No recap yet</span>
        )}
      </div>

      {/* real recap, when the speech service produced one */}
      {summaries.length
        ? summaries.map((s) => (
            <div className="aicard" key={s.id}>
              <div className="ac-head">
                <span className="ac-kind">
                  <Ic n="spark" size={12} fill /> Summary
                </span>
                <span className="src ai" style={{ marginLeft: 'auto' }}>
                  Speech service · live
                </span>
              </div>
              <div className="ac-body">{s.text}</div>
            </div>
          ))
        : null}

      {recap ? (
        <>
          <div className="aicard">
            <div className="ac-head">
              <span className="ac-kind">
                <Ic n="spark" size={12} fill /> Reason for contact
              </span>
              <span style={{ marginLeft: 'auto' }}>
                <DemoChip />
              </span>
            </div>
            <div className="ac-body">{recap.reason}</div>
          </div>

          <div className="aicard">
            <div className="ac-head">
              <span className="ac-kind">
                <Ic n="spark" size={12} fill /> What happened
              </span>
            </div>
            <div className="ac-body">{recap.happened}</div>
          </div>

          <div className="aicard">
            <div className="ac-head">
              <span className="ac-kind">
                <Ic n="spark" size={12} fill /> Outcome
              </span>
            </div>
            <div className="ac-body">
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                {recap.outcome.map((o) => (
                  <span className={`tag ${o.tone}`} key={o.label}>
                    {o.label}
                  </span>
                ))}
              </div>
              {recap.outcomeNote}
            </div>
          </div>

          <div className="aicard">
            <div className="ac-head">
              <span className="ac-kind">
                <Ic n="spark" size={12} fill /> Action items
              </span>
            </div>
            <div className="ac-body">
              {recap.actions.map((a) => (
                <div className="action-row" key={a.text}>
                  <span className="action-box" />
                  <span style={{ flex: 1, fontSize: 12.5 }}>{a.text}</span>
                  <span className="tag acc">{a.owner}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      ) : null}

      {/* "How the call felt" — the prototype's wrap-up chart: the same derived
          sentiment the live spark shows, drawn over the whole call. Only the
          live transcript can give this, so stored-only calls don't show it. */}
      {(() => {
        const spoken = turns.filter((t) => !t.isSummary);
        const series = sentimentSeries(spoken);
        if (series.length < 2) return null;
        const w = 280;
        const h = 64;
        const step = w / (series.length - 1);
        const y = (v: number) => h / 2 - (v / 100) * (h / 2 - 6);
        const line = series
          .map((v, i) => `${i ? 'L' : 'M'}${(i * step).toFixed(1)},${y(v).toFixed(1)}`)
          .join(' ');
        const area = `${line} L${w},${h} L0,${h} Z`;
        const last = series[series.length - 1];
        const tone = last < -15 ? 'neg' : last > 15 ? 'pos' : 'neu';
        return (
          <div className="panel-card">
            <div className="pc-head" style={{ padding: '11px 14px' }}>
              <h3>How the call felt</h3>
              <span className="src">live transcript · derived</span>
            </div>
            <div className="pc-body" style={{ padding: '6px 14px 12px' }}>
              <svg
                className={`sum-feel ${tone}`}
                viewBox={`0 0 ${w} ${h}`}
                preserveAspectRatio="none"
                role="img"
                aria-label="Customer sentiment across the call"
              >
                <line x1="0" y1={h / 2} x2={w} y2={h / 2} className="sum-feel-base" />
                <path d={area} className="sum-feel-area" />
                <path d={line} className="sum-feel-line" />
              </svg>
              <div className="sum-feel-legend">
                <span>start</span>
                <span>
                  ended {last < -15 ? 'negative' : last > 15 ? 'positive' : 'neutral'}
                </span>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Script result — each checklist line with whether the transcript shows
          it was said, the prototype's wrap-up card. Same rules as the stage's
          quality checklist. */}
      {measured ? (
        <div className="panel-card">
          <div className="pc-head" style={{ padding: '11px 14px' }}>
            <h3>Script result</h3>
            <span className={`tag ${checklist.every(Boolean) ? 'pos' : 'warn'}`}>
              {checklist.filter(Boolean).length} / {checklist.length}
            </span>
            <span className="src" style={{ marginLeft: 'auto' }}>
              transcript · derived
            </span>
          </div>
          <div className="pc-body tight" style={{ padding: '10px 14px 14px' }}>
            {CHECKLIST.map((item, i) => (
              <div className="sum-check-row" key={item.label}>
                <span className={`sum-check-box ${checklist[i] ? 'on' : ''}`}>
                  {checklist[i] ? <Ic n="check" size={10} /> : null}
                </span>
                <span style={{ color: checklist[i] ? undefined : 'var(--ink-3)' }}>
                  {item.label}
                </span>
                {checklist[i] ? (
                  <span className="tag pos" style={{ marginLeft: 'auto' }}>
                    detected
                  </span>
                ) : (
                  <span className="tag neu" style={{ marginLeft: 'auto' }}>
                    not heard
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* measured vs modelled, kept apart on purpose */}
      <div className="panel-card">
        <div className="pc-head" style={{ padding: '11px 14px' }}>
          <h3>Call measures</h3>
        </div>
        <div className="pc-body" style={{ padding: '10px 14px 14px' }}>
          <div className="kv">
            <span className="k">
              Sentiment <span className="src">derived</span>
            </span>
            <span className="v" style={{ color: sentimentColor(sentiment) }}>
              {measured ? `${sentiment > 0 ? '+' : ''}${sentiment}` : '—'}
            </span>
          </div>
          <div className="kv">
            <span className="k">
              Talk ratio <span className="src">measured</span>
            </span>
            <span className="v">{measured ? `You ${talk}% · Customer ${100 - talk}%` : '—'}</span>
          </div>
          <div className="kv">
            <span className="k">
              Checklist <span className="src">derived</span>
            </span>
            <span className="v">
              {checklist.filter(Boolean).length} / {checklist.length}
            </span>
          </div>
          <div className="kv">
            <span className="k">
              Transcript turns <span className="src live">live</span>
            </span>
            <span className="v num">{turns.length}</span>
          </div>
          {recap
            ? recap.stats
                .filter((s) => s.k === 'Inferred CSAT' || s.k === 'Auto-QA score')
                .map((s) => (
                  <div className="kv" key={s.k}>
                    <span className="k">
                      {s.k} <DemoChip label="demo" />
                    </span>
                    <span
                      className="v"
                      style={{
                        color: s.tone
                          ? `var(--${s.tone === 'warn' ? 'warn' : s.tone === 'neg' ? 'crit' : 'live'})`
                          : undefined,
                      }}
                    >
                      {s.v}
                    </span>
                  </div>
                ))
            : null}
        </div>
      </div>

      {!measured ? (
        <div className="demo-foot">
          {DEMO_ENABLED
            ? 'No transcript was captured for this call, so the measured rows read “—”. The recap above is placeholder content for layout review.'
            : 'No transcript was captured for this call, so the measured rows read “—”. A recap appears once the speech service is connected and transcribes a call.'}
        </div>
      ) : null}
    </div>
  );
};

export default SummaryPane;
