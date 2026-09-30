/* The AI agent feature band: words on the left, an illustration on the right.
   Shown only on the AI tab, under the plan cards. */
import { useNavigate } from 'react-router-dom';
import { TALK_TO_SALES_PATH } from '@/lib/pricing-cards';

/* Chat only, the same rule as PRODUCT_BLURB.AI: the voice runtime has not
   carried a call since 26 August and transcription is off on every plan we
   sell, so neither is promised here. When voice is provably back, the voice
   clause returns in the blurb and here together. Each point below is a row
   the AI records actually carry (see AI_PARITY_SECTIONS). */
const POINTS = [
  'Answers your web chat on its own, from your own documents and FAQs',
  'Hands over to a teammate the moment it should, with the history attached',
  'Connects to the tools your team already works in',
  'Every conversation kept and searchable, with analytics on what customers asked',
];

/* Drawn rather than photographed: it follows the portal's brand colour, stays
   sharp on every screen and adds nothing to the download. */
const AgentArtwork = () => (
  <svg className="pp-band-art" viewBox="0 0 640 460" role="img" aria-label="An AI agent answering a customer, offering times and confirming the booking">
    <defs>
      <linearGradient id="pp-band-bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="var(--pp-accent)" stopOpacity="0.22" />
        <stop offset="55%" stopColor="var(--pp-accent)" stopOpacity="0.10" />
        <stop offset="100%" stopColor="var(--pp-accent)" stopOpacity="0.28" />
      </linearGradient>
      <filter id="pp-band-shadow" x="-20%" y="-20%" width="140%" height="150%">
        <feDropShadow dx="0" dy="6" stdDeviation="10" floodColor="#0d1526" floodOpacity="0.14" />
      </filter>
    </defs>

    <rect x="0" y="0" width="640" height="460" rx="22" fill="url(#pp-band-bg)" />
    <rect x="0.5" y="0.5" width="639" height="459" rx="21.5" fill="none" stroke="var(--pp-accent)" strokeOpacity="0.18" />

    {/* what the caller asked for */}
    <g filter="url(#pp-band-shadow)">
      <rect x="44" y="40" width="372" height="76" rx="16" fill="#ffffff" />
    </g>
    <text x="68" y="70" className="pp-art-quote">&ldquo;Can I move my delivery</text>
    <text x="68" y="94" className="pp-art-quote">to Thursday instead?&rdquo;</text>

    {/* the agent has already checked who is calling */}
    <g filter="url(#pp-band-shadow)">
      <rect x="72" y="140" width="228" height="52" rx="26" fill="#ffffff" />
    </g>
    <circle cx="102" cy="166" r="14" fill="var(--pp-accent)" fillOpacity="0.14" />
    <path d="M95.5 166.5l4.5 4.5 8.5-9" fill="none" stroke="var(--pp-accent)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <text x="126" y="171" className="pp-art-chip">Customer verified</text>

    {/* the times it offered */}
    <g filter="url(#pp-band-shadow)">
      <rect x="96" y="212" width="480" height="112" rx="18" fill="#ffffff" />
    </g>
    <text x="122" y="243" className="pp-art-label">Next available</text>
    {[
      { d: 'MON', n: '05' },
      { d: 'TUE', n: '06' },
      { d: 'WED', n: '07' },
      { d: 'THU', n: '08', on: true },
      { d: 'FRI', n: '09' },
    ].map((slot, i) => {
      const x = 122 + i * 88;
      return (
        <g key={slot.d}>
          <rect x={x} y="258" width="76" height="48" rx="12" fill={slot.on ? 'var(--pp-accent)' : '#f2f5fb'} />
          <text x={x + 38} y="277" textAnchor="middle" className={slot.on ? 'pp-art-day pp-art-on' : 'pp-art-day'}>{slot.d}</text>
          <text x={x + 38} y="296" textAnchor="middle" className={slot.on ? 'pp-art-num pp-art-on' : 'pp-art-num'}>{slot.n}</text>
        </g>
      );
    })}

    {/* and what it booked */}
    <g filter="url(#pp-band-shadow)">
      <rect x="140" y="348" width="460" height="88" rx="18" fill="#ffffff" />
    </g>
    <rect x="164" y="370" width="44" height="44" rx="13" fill="var(--pp-accent)" fillOpacity="0.14" />
    <path d="M178 392.5l4.5 4.5 11-11.5" fill="none" stroke="var(--pp-accent)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    <text x="224" y="385" className="pp-art-title">Delivery moved</text>
    <text x="224" y="406" className="pp-art-meta">Handled by the AI agent in 38 seconds</text>
    <text x="576" y="385" textAnchor="end" className="pp-art-title">Thu 08</text>
    <text x="576" y="406" textAnchor="end" className="pp-art-meta">2:00pm</text>
  </svg>
);

const AiAgentBand = () => {
  const navigate = useNavigate();
  return (
    <section className="pp-band" aria-labelledby="pp-band-title">
      <div className="pp-band-words">
        <h2 className="pp-band-title" id="pp-band-title">AI agent</h2>
        <p className="pp-band-lead">
          Answer every chat the moment it arrives, and hand over to a person the second it matters.
        </p>
        <ul className="pp-band-points">
          {POINTS.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <button type="button" className="pp-btn pp-btn--primary pp-band-btn" onClick={() => navigate(TALK_TO_SALES_PATH)}>
          Talk to sales
        </button>
      </div>
      <div className="pp-band-media">
        <AgentArtwork />
      </div>
    </section>
  );
};

export default AiAgentBand;
