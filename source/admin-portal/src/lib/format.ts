/* How a number reaches the screen.
 *
 * Pure, and separate from the series maths, because formatting is where a
 * console quietly loses credibility: $2878.4099999 in a headline, "1.0e+3"
 * on an axis, or a currency symbol that changes between two cards showing the
 * same money. Proven in admin-portal/tests/series-test.cjs.
 */

const NBSP = " ";

/** Money, for a headline or a table cell. Two decimals below a thousand, none
    above it - the cents matter on a $4.50 charge and are noise on $12,480. */
export const money = (value: number, currency: string = "USD"): string => {
    const n = Number.isFinite(value) ? value : 0;
    /* Decide on the ROUNDED figure, not the raw one. Testing 999.999 against the
       threshold picks two decimals and then rounds it up, printing "$1,000.00"
       right next to a "$1,000" - the same number formatted two ways. */
    const rounded = Math.round(n * 100) / 100;
    const decimals = Math.abs(rounded) >= 1000 ? 0 : 2;
    try {
        return new Intl.NumberFormat(undefined, {
            style: "currency",
            currency,
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
        }).format(rounded);
    } catch {
        /* An unknown currency code must not blank the figure. */
        return `${currency} ${rounded.toFixed(decimals)}`;
    }
};

/** Money on a chart axis, where width is scarce: $1.2k, $940. */
export const moneyCompact = (value: number, currency: string = "USD"): string => {
    const n = Number.isFinite(value) ? value : 0;
    try {
        return new Intl.NumberFormat(undefined, {
            style: "currency",
            currency,
            notation: "compact",
            maximumFractionDigits: 1,
        }).format(n);
    } catch {
        return `${currency} ${compact(n)}`;
    }
};

/** A plain count: 4,089. */
export const count = (value: number): string => {
    const n = Number.isFinite(value) ? Math.round(value) : 0;
    try {
        return new Intl.NumberFormat().format(n);
    } catch {
        return String(n);
    }
};

/** A count where width is scarce: 4.1k, 1.2M. */
export const compact = (value: number): string => {
    const n = Number.isFinite(value) ? value : 0;
    try {
        return new Intl.NumberFormat(undefined, {
            notation: "compact",
            maximumFractionDigits: 1,
        }).format(n);
    } catch {
        return String(Math.round(n));
    }
};

/** A change, already signed: +12.4%, -3%. One decimal, and only when it earns
    its place - "+12.0%" is a decimal spent on nothing. */
export const percent = (value: number | null): string => {
    if (value === null || !Number.isFinite(value)) return "--";
    const rounded = Math.round(value * 10) / 10;
    const body = Number.isInteger(rounded) ? String(Math.abs(rounded)) : Math.abs(rounded).toFixed(1);
    const sign = rounded > 0 ? "+" : rounded < 0 ? "-" : "";
    return `${sign}${body}%`;
};

/** Seconds as a duration a person reads: 1h 04m, 3m 12s, 45s. */
export const duration = (seconds: number): string => {
    const total = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const rest = total % 60;
    if (hours) return `${hours}h${NBSP}${String(minutes).padStart(2, "0")}m`;
    if (minutes) return `${minutes}m${NBSP}${String(rest).padStart(2, "0")}s`;
    return `${rest}s`;
};
