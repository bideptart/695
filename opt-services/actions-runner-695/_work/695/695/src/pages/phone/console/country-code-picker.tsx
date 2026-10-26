import { useEffect, useMemo, useRef, useState } from 'react';
import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { DIAL_COUNTRIES, findCountry, type DialCountry } from '@/lib/broadcasting/countries';

const POPULAR: CountryCode[] = ['US', 'CA', 'GB', 'IN', 'AU'];

/* SVG flags, not emoji: Windows draws flag emoji from a colour font that
   blurs at this size. Same CDN the flag-emoji font already comes from, pinned
   to one release so a flag can't change under us. */
const FLAG_CDN = 'https://cdn.jsdelivr.net/npm/flag-icons@7.2.3/flags/4x3/';

const SvgFlag = ({ code }: { code: string }) => (
  <img
    className="ccp-flag"
    src={`${FLAG_CDN}${code.toLowerCase()}.svg`}
    alt=""
    width={20}
    height={15}
    loading="lazy"
    decoding="async"
  />
);

/* Longest calling code the typed digits start with, so +1242 (Bahamas) wins
   over +1 and a number never keeps half of its old code. */
const callingCodeOf = (digits: string) =>
  DIAL_COUNTRIES.reduce<string>((best, c) => {
    const code = c.dialCode.slice(1);
    return digits.startsWith(code) && code.length > best.length ? code : best;
  }, '');

/** The dial string with `country`'s code in front, replacing any code already there. */
export const withCallingCode = (dial: string, country: DialCountry) => {
  const value = dial.trim();
  if (/[a-z]/i.test(value)) return country.dialCode;
  const digits = value.replace(/\D/g, '');
  const rest = value.startsWith('+') ? digits.slice(callingCodeOf(digits).length) : digits;
  return `${country.dialCode}${rest}`;
};

const GlobeIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
  </svg>
);

const SearchIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.3-4.3" />
  </svg>
);

const CloseIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);

/**
 * The dialler's country-code picker: a button at the left edge of the number
 * field and a list that opens under it. It renders inside the console rather
 * than in a portal so it takes the console's own colours and dark mode.
 * The parent row must be `position: relative`; the list anchors to it.
 */
const CountryCodePicker = ({
  dial,
  onPick,
}: {
  dial: string;
  onPick: (next: string) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  /* Which country was chosen, because a code alone cannot say: +1 is the US,
     Canada and twenty-odd others. Forgotten once the number no longer starts
     with that code. */
  const [chosen, setChosen] = useState<CountryCode | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const chosenCountry = chosen ? findCountry(chosen) : undefined;
  const showsChosen = Boolean(chosenCountry && dial.trim().startsWith(chosenCountry.dialCode));

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^\+/, '');
    if (!q) return null;
    /* Best match first, so Enter on "44" picks the United Kingdom rather than
       Guernsey, which merely sorts before it. */
    const rank = (c: DialCountry) => {
      const name = c.name.toLowerCase();
      const code = c.dialCode.slice(1);
      const popular = POPULAR.indexOf(c.code);
      const hit =
        c.code.toLowerCase() === q || code === q || name.startsWith(q) ? 0 : code.startsWith(q) ? 1 : 2;
      return hit * 10 + (popular >= 0 ? popular : 5);
    };
    return DIAL_COUNTRIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.dialCode.slice(1).startsWith(q) ||
        c.code.toLowerCase() === q,
    ).sort((a, b) => rank(a) - rank(b));
  }, [query]);

  const pick = (country: DialCountry) => {
    setChosen(country.code);
    onPick(withCallingCode(dial, country));
    setOpen(false);
    setQuery('');
  };

  const row = (c: DialCountry) => (
    <button
      type="button"
      role="option"
      aria-selected={showsChosen && chosen === c.code}
      key={c.code}
      className={`ccp-row${showsChosen && chosen === c.code ? ' on' : ''}`}
      onClick={() => pick(c)}
    >
      <SvgFlag code={c.code} />
      <span className="ccp-name">{c.name}</span>
      <span className="ccp-code">{c.dialCode}</span>
    </button>
  );

  /* Otherwise the flag of whatever full number was typed or pasted. */
  const typedCountry = useMemo(() => {
    const value = dial.trim();
    return value.startsWith('+') ? parsePhoneNumberFromString(value)?.country : undefined;
  }, [dial]);
  const flagCode = showsChosen ? chosen : typedCountry;

  return (
    <div ref={rootRef} className="ccp">
      <button
        type="button"
        className={`ccp-trigger${open ? ' open' : ''}`}
        aria-label="Choose country code"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {flagCode ? <SvgFlag code={flagCode} /> : <GlobeIcon />}
      </button>
      {open ? (
        <div className="ccp-pop">
          <div className="ccp-head">
            <label className="ccp-search">
              <SearchIcon />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && results?.length) pick(results[0]);
                }}
                placeholder="Search country or code"
                aria-label="Search country or code"
                autoComplete="off"
              />
            </label>
            <button type="button" className="ccp-close" aria-label="Close" onClick={() => setOpen(false)}>
              <CloseIcon />
            </button>
          </div>
          <div className="ccp-list" role="listbox" aria-label="Countries">
            {results ? (
              results.length ? (
                results.map(row)
              ) : (
                <div className="ccp-empty">No country matches “{query.trim()}”</div>
              )
            ) : (
              <>
                <div className="ccp-group">Popular</div>
                {POPULAR.map((code) => findCountry(code)).filter(Boolean).map((c) => row(c!))}
                <div className="ccp-group">All countries</div>
                {DIAL_COUNTRIES.map(row)}
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default CountryCodePicker;
