/* Choosing a phone number.
 *
 * One component for every place a customer picks a number - the Add Number
 * wizard and the sign-up step - because they were drifting apart and somebody
 * buying their second number should recognise the screen they bought their
 * first one on.
 *
 * This is deliberately the /get-started number step, not an imitation of it: it
 * uses that screen's own `gs-*` markup and stylesheet, and its own helpers -
 * `prettyNumber`, `countdownLabel`, `NUMBER_TYPE_HINT`. Nothing here restates a
 * layout or a format that already exists, so the three screens cannot drift
 * into three different ideas of what a phone number looks like.
 *
 * The `gs-*` rules are written against tokens (`--surface`, `--line`,
 * `--accent`) that mcm-page.css only defines under `.mcm-page` / `.mcm-dialog`.
 * Neither host wraps its content in either, so the block carries `.mcm-dialog`
 * itself - the variant that brings the tokens and the controls but NOT a page
 * background, which is exactly right for something embedded inside another
 * screen.
 */
import '@/components/mcm/mcm-page.css';
import '@/pages/get-started/get-started.css';
import {
    NUMBER_TYPE_HINT,
    countdownLabel,
    prettyNumber,
} from '@/lib/get-started-flow';

export interface PickableNumber {
    /** What the caller stores when this one is chosen. */
    id: string;
    /** Digits as the carrier gives them, e.g. 12135103420. */
    number: string;
    area_code?: string | null;
    area_name?: string | null;
    region_name?: string | null;
    /** True when it came off our own shelf rather than a carrier search. */
    from_inventory?: boolean;
    /** Carrier feature codes, e.g. voice_in, sms_out. */
    features?: string[] | null;
}

/* A feature may arrive as a code string or as { name } (as on the Unified
   reference); anything else is ignored rather than crashing startsWith. */
const featureCode = (f: unknown): string => {
    if (typeof f === 'string') return f;
    if (f && typeof f === 'object' && 'name' in (f as object)) {
        return String((f as { name?: unknown }).name ?? '');
    }
    return '';
};

// Carrier feature codes as the customer reads them.
const featureNames = (numbers: PickableNumber[]): string[] => {
    const codes = new Set(
        numbers.flatMap((n) =>
            (Array.isArray(n.features) ? n.features : []).map(featureCode).filter(Boolean),
        ),
    );
    const out: string[] = [];
    if ([...codes].some((c) => c.startsWith('voice'))) out.push('Voice calls');
    if ([...codes].some((c) => c.startsWith('sms'))) out.push('SMS');
    if ([...codes].some((c) => c === 't38' || c.startsWith('fax'))) out.push('Fax');
    return out;
};

export interface PickableOption {
    label: string;
    value: string;
}

interface NumberPickerProps {
    numbers: PickableNumber[];
    selectedId?: string | null;
    onSelect: (item: PickableNumber) => void;
    loading?: boolean;

    /* Multi-select. Passing `selectedIds` switches the list from "pick one" to
       "pick up to `maxSelectable`" - sign-up uses it so a customer can take
       their whole allowance in one pass, the Add Number wizard does not pass it
       and keeps the single-select behaviour it has always had. Leaving it
       undefined is what preserves that, so it must stay optional. */
    selectedIds?: string[] | null;
    onToggle?: (item: PickableNumber) => void;
    maxSelectable?: number;

    heading?: string;
    /** One line per paragraph, shown under the heading. */
    subheadings?: string[];

    /* The countries a number can actually be bought in. Rendered only when
       there is more than one; a single-option dropdown is a label, and the
       screen above already names the country. */
    countries?: PickableOption[];
    selectedCountry?: string;
    onCountryChange?: (value: string) => void;

    /* The states we hold stock in. Without one the shelf spreads its answer one
       number per state, which is a good sample but a poor shopping list - a
       business buying several numbers wants them in one place. Selecting a state
       narrows the list to it. Rendered only when there is more than one to pick
       between, for the same reason as `countries`. */
    regions?: PickableOption[];
    selectedRegion?: string;
    onRegionChange?: (value: string) => void;
    regionLabel?: string;
    /** The "no state chosen" option's label. */
    regionAnyLabel?: string;

    types?: PickableOption[];
    selectedType?: PickableOption | null;
    onTypeChange?: (t: PickableOption) => void;

    /* An optional area code, for shelves big enough that "any number in the
       country" is not a useful answer. Blank means no narrowing. */
    areaCodeValue?: string;
    onAreaCodeChange?: (value: string) => void;
    areaCodeLabel?: string;
    areaCodeHint?: string;

    /** Seconds until the list refreshes. Null hides the countdown. */
    refreshSeconds?: number | null;
    emptyMessage?: string;
    /** Five is what the shelf hands out, so five is what we show. */
    limit?: number;
    /** The line of small print under the numbers. */
    finePrint?: string;
}

const NumberPicker = ({
    numbers,
    selectedId = null,
    onSelect,
    selectedIds = null,
    onToggle,
    maxSelectable = 5,
    loading = false,
    heading,
    subheadings = [],
    countries = [],
    selectedCountry = '',
    onCountryChange,
    regions = [],
    selectedRegion = '',
    onRegionChange,
    regionLabel = 'State',
    regionAnyLabel = 'A spread across every state we hold',
    types,
    selectedType = null,
    onTypeChange,
    areaCodeValue,
    onAreaCodeChange,
    areaCodeLabel = 'Area code',
    areaCodeHint = 'Optional. Leave blank to see numbers from anywhere.',
    refreshSeconds = null,
    emptyMessage = 'No number is available for this selection.',
    limit = 5,
    finePrint,
}: NumberPickerProps) => {
    const shown = (numbers || []).slice(0, limit);
    const fromStock = shown.some((n) => n.from_inventory);

    /* One decision, made once: is this list picking one number or several? The
       buttons, the heading and the click handler all read from it, so they
       cannot disagree about which mode the list is in. */
    const isMulti = Array.isArray(selectedIds);
    const chosen = selectedIds ?? [];
    const atLimit = isMulti && chosen.length >= maxSelectable;
    const isChosen = (id: string) => (isMulti ? chosen.includes(id) : selectedId === id);

    return (
        <div className="mcm-dialog">
            <div className="gs-card gs-wide" style={{ maxWidth: '100%', border: 0, boxShadow: 'none', padding: 0 }}>
                {heading ? <h1>{heading}</h1> : null}
                {subheadings.filter(Boolean).map((line) => (
                    <p className="gs-sub" key={line}>
                        {line}
                    </p>
                ))}

                {/* A dropdown holding one option is not a choice, it is a
                    label taking up a row. Show it only when there is something
                    to pick between. */}
                {countries.length > 1 ? (
                    <label className="gs-field">
                        <span>Country</span>
                        <select
                            className="mcm-field"
                            value={selectedCountry}
                            onChange={(e) => onCountryChange?.(e.target.value)}
                        >
                            {countries.map((c) => (
                                <option key={c.value} value={c.value}>
                                    {c.label}
                                </option>
                            ))}
                        </select>
                    </label>
                ) : null}

                {regions.length > 1 && onRegionChange ? (
                    <label className="gs-field">
                        <span>{regionLabel}</span>
                        <select
                            className="mcm-field"
                            value={selectedRegion}
                            onChange={(e) => onRegionChange(e.target.value)}
                        >
                            <option value="">{regionAnyLabel}</option>
                            {regions.map((r) => (
                                <option key={r.value} value={r.value}>
                                    {r.label}
                                </option>
                            ))}
                        </select>
                    </label>
                ) : null}

                {/* One type on sale: state it and its features instead of offering a one-button choice. */}
                {types && types.length === 1 ? (
                    <div className="gs-question">
                        <div className="gs-q">Number type</div>
                        <p className="gs-sub">
                            <strong>{types[0].label}</strong>
                            {featureNames(numbers).map((f) => ` · ${f}`).join('')}
                        </p>
                    </div>
                ) : types && types.length > 1 ? (
                    <div className="gs-question">
                        <div className="gs-q">Number type</div>
                        <div className="gs-picks">
                            {types.map((t) => (
                                <button
                                    type="button"
                                    key={t.value}
                                    className={`gs-pick${selectedType?.value === t.value ? ' on' : ''}`}
                                    onClick={() => onTypeChange?.(t)}
                                >
                                    {t.label}
                                    {NUMBER_TYPE_HINT[t.label] ? <small>{NUMBER_TYPE_HINT[t.label]}</small> : null}
                                </button>
                            ))}
                        </div>
                    </div>
                ) : null}

                {onAreaCodeChange ? (
                    <label className="gs-field">
                        <span>{areaCodeLabel}</span>
                        <input
                            className="mcm-field"
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            maxLength={5}
                            placeholder="e.g. 415"
                            value={areaCodeValue ?? ''}
                            /* Digits only, and never more than the field allows.
                               Typing a letter should do nothing, not search for
                               something the carrier will reject. */
                            onChange={(e) => onAreaCodeChange(e.target.value.replace(/\D/g, '').slice(0, 5))}
                        />
                        <small className="gs-sub">{areaCodeHint}</small>
                    </label>
                ) : null}

                {loading ? <p className="gs-sub">Looking for numbers…</p> : null}

                {!loading && shown.length ? (
                    <div className="gs-question">
                        <div className="gs-q">
                            {fromStock ? 'Ready now, from our own stock' : 'Available from the carrier'}
                            {/* The count is the only thing telling somebody they
                                may take more than one, and that they are near
                                the ceiling. Without it the limit is discovered
                                by a button going dead. */}
                            {isMulti ? (
                                <span className="gs-countdown num">
                                    {chosen.length} of {maxSelectable} chosen
                                </span>
                            ) : refreshSeconds != null ? (
                                <span className="gs-countdown num">
                                    List refreshes in {countdownLabel(refreshSeconds)}
                                </span>
                            ) : null}
                        </div>
                        <div className="gs-numbers">
                            {shown.map((n) => {
                                const where = [n.area_name, n.region_name].filter(Boolean).join(', ');
                                const on = isChosen(n.id);
                                /* At the ceiling the unchosen go quiet rather
                                   than vanishing - a list that reflows as you
                                   pick makes you lose your place. The chosen
                                   ones stay live so a pick is undoable. */
                                const blocked = atLimit && !on;
                                return (
                                    <button
                                        type="button"
                                        key={`${n.id}-${n.number}`}
                                        className={`gs-number num${on ? ' on' : ''}`}
                                        aria-pressed={on}
                                        disabled={blocked}
                                        style={blocked ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
                                        onClick={() => (isMulti ? onToggle?.(n) : onSelect(n))}
                                    >
                                        {prettyNumber(n.number)}
                                        <small>{where || selectedType?.label || ''}</small>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                ) : null}

                {!loading && !shown.length ? <p className="gs-fault">{emptyMessage}</p> : null}

                {finePrint ? <p className="gs-fine">{finePrint}</p> : null}
            </div>
        </div>
    );
};

export default NumberPicker;
