import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ic } from './icons';
import {
  AUTO_LANGUAGE,
  TRANSLATE_ACCENTS,
  loadLanguagePrefs,
  saveLanguagePrefs,
  translateStateLabel,
  type TranslateAccent,
  type TranslateLanguage,
} from '@/lib/translate-api';
import type { CallTranslation } from './use-call-translation';
import './translate-panel.css';

/* The Translate card on the live call: which language each person hears,
   start / pause / resume, and switching languages while the call goes on.
   Either person may SPEAK any language: each sentence is recognised and
   translated into the language the listener hears. Same card shape as the
   conference-members and call-script panels beside it. */
const LanguageSelect = ({
  id,
  label,
  value,
  languages,
  detected,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  languages: TranslateLanguage[];
  detected?: string | null;
  disabled?: boolean;
  onChange: (code: string) => void;
}) => (
  <label className="xl-field" htmlFor={id}>
    <span className="xl-field-label">{label}</span>
    <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value={AUTO_LANGUAGE}>{detected ? `Auto-detect · ${detected}` : 'Auto-detect'}</option>
      {languages.map((l) => (
        <option key={l.code} value={l.code}>
          {l.name === l.native ? l.name : `${l.name} · ${l.native}`}
        </option>
      ))}
    </select>
  </label>
);

const TranslatePanel = ({
  translation,
  otherPartyName,
  onClose,
}: {
  translation: CallTranslation;
  otherPartyName: string;
  onClose: () => void;
}) => {
  const { status, languages, busy, error, available } = translation;
  const plan = status?.plan ?? null;
  const needsAddOn = Boolean(plan && !plan.entitled);
  const state = status?.state ?? 'off';
  const live = state === 'on' || state === 'paused' || state === 'connecting';

  const prefs = useMemo(loadLanguagePrefs, []);
  const [langA, setLangA] = useState(status?.lang_a || prefs.a);
  const [langB, setLangB] = useState(status?.lang_b || prefs.b);

  /* While translation is running the service's languages are the truth (another
     tab, or the other side's phone, may have changed them). */
  useEffect(() => {
    if (live && status?.lang_a) setLangA(status.lang_a);
    if (live && status?.lang_b) setLangB(status.lang_b);
  }, [live, status?.lang_a, status?.lang_b]);

  const same = langA === langB && langA !== AUTO_LANGUAGE;
  const changed = live && (langA !== status?.lang_a || langB !== status?.lang_b);
  const nameOf = (code: string) => languages.find((l) => l.code === code)?.name || code;
  const detectedA = live && status?.detected_a ? nameOf(status.detected_a) : null;
  const detectedB = live && status?.detected_b ? nameOf(status.detected_b) : null;
  /* What a person hears, in words: a language, the detected one, or (Auto, not yet
     recognised) the other person's own voice. */
  const hearing = (code: string, detected: string | null) =>
    code !== AUTO_LANGUAGE ? nameOf(code) : detected || 'their own language, once recognised';
  const waiting = live && ((langA === AUTO_LANGUAGE && !detectedA) || (langB === AUTO_LANGUAGE && !detectedB));

  const start = async () => {
    saveLanguagePrefs(langA, langB);
    await translation.start(langA, langB);
  };
  const apply = async () => {
    saveLanguagePrefs(langA, langB);
    await translation.applyLanguages(langA, langB);
  };

  return (
    <div className="card card-pad console-embed-panel xl-panel" role="region" aria-label="Live translation">
      <div className="xl-head">
        <span className="sect-title">
          <Ic n="globe" size={13} />
          Live translation
        </span>
        <span className={`xl-pill xl-pill-${state}`} aria-live="polite">
          {state === 'connecting' ? <span className="xl-spinner" aria-hidden /> : null}
          {translateStateLabel(state)}
        </span>
        <button type="button" className="thumb" style={{ marginLeft: 'auto' }} onClick={onClose} aria-label="Close translation">
          <Ic n="x" size={13} />
        </button>
      </div>

      <div className="xl-pair">
        <LanguageSelect
          id="xl-lang-a"
          label="You hear"
          value={langA}
          languages={languages}
          detected={detectedA}
          disabled={Boolean(busy)}
          onChange={setLangA}
        />
        <button
          type="button"
          className="thumb xl-swap"
          title="Swap languages"
          aria-label="Swap languages"
          disabled={Boolean(busy)}
          onClick={() => {
            setLangA(langB);
            setLangB(langA);
          }}
        >
          <Ic n="swap" size={14} />
        </button>
        <LanguageSelect
          id="xl-lang-b"
          label={`${otherPartyName || 'The other person'} hears`}
          value={langB}
          languages={languages}
          detected={detectedB}
          disabled={Boolean(busy)}
          onChange={setLangB}
        />
      </div>

      {state === 'on' ? (
        <p className="xl-note">
          You hear them in <strong>{hearing(langA, detectedA)}</strong>; they hear you in{' '}
          <strong>{hearing(langB, detectedB)}</strong>. Either of you can speak any language.
          {waiting ? ' Until a language is recognised (a sentence or two), that person hears the original voice.' : ''}
        </p>
      ) : state === 'paused' ? (
        <p className="xl-note">Paused — you are both hearing each other’s own voices. Resume any time.</p>
      ) : (
        <p className="xl-note">
          Choose the language each of you hears; Auto-detect answers a person in the language they speak. Either of
          you can speak any language — each sentence is recognised and translated about 4–6 seconds later. The call
          stays connected; a short pause while translation starts is normal.
        </p>
      )}

      {state === 'on' ? (
        <label className="xl-check">
          <input
            type="checkbox"
            checked={Boolean(status?.original_voice)}
            disabled={Boolean(busy)}
            onChange={(e) => void translation.setOriginalVoice(e.target.checked)}
          />
          <span>
            Hear their real voice first
            <span className="xl-check-hint"> — then the translation; their voice drops while it plays</span>
          </span>
        </label>
      ) : null}

      {state === 'on' ? (
        <label className="xl-field" htmlFor="xl-accent">
          <span className="xl-field-label">English voice accent</span>
          <select
            id="xl-accent"
            value={status?.accent ?? 'american'}
            disabled={Boolean(busy)}
            onChange={(e) => void translation.setAccent(e.target.value as TranslateAccent)}
          >
            {TRANSLATE_ACCENTS.map((a) => (
              <option key={a.code} value={a.code}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {needsAddOn ? (
        <p className="xl-warn">
          Live call translation is an add-on. A company admin can add it in{' '}
          <Link to="/admin-settings/billing/add-ons">Billing › Add-ons</Link>.
        </p>
      ) : plan ? (
        <p className="xl-meta">
          {plan.included_left > 0
            ? `${plan.included_left} of ${plan.included_minutes} included minutes left this month.`
            : `Included minutes used — $${plan.rate_per_minute.toFixed(2)} per started minute from the account balance.`}
        </p>
      ) : null}
      {same ? <p className="xl-warn">Pick two different languages to translate between.</p> : null}
      {!available ? <p className="xl-error">Translation service is not reachable right now.</p> : null}
      {error ? <p className="xl-error" role="alert">{error}</p> : null}

      <div className="xl-actions">
        {!live ? (
          <button type="button" className="btn primary" disabled={Boolean(busy) || same || !available || needsAddOn} onClick={start}>
            {busy === 'start' ? 'Starting…' : 'Start translation'}
          </button>
        ) : (
          <>
            <button type="button" className="btn primary" disabled={Boolean(busy) || same || !changed} onClick={apply}>
              {busy === 'languages' ? 'Switching…' : 'Switch languages'}
            </button>
            {state === 'paused' ? (
              <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => translation.resume()}>
                {busy === 'resume' ? 'Resuming…' : 'Resume translation'}
              </button>
            ) : (
              <button type="button" className="btn" disabled={Boolean(busy) || state !== 'on'} onClick={() => translation.pause()}>
                {busy === 'pause' ? 'Pausing…' : 'Pause'}
              </button>
            )}
          </>
        )}
      </div>

      <p className="xl-privacy">
        <Ic n="shield" size={11} /> While translation is on, call audio is processed by Google Gemini to translate it.
      </p>
    </div>
  );
};

export default TranslatePanel;
