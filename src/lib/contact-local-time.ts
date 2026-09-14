/* What time it is where the person we are about to call actually is.
 *
 * An agent looking at a lead has no idea whether it is 14:00 or 06:00 for the
 * other side, and the campaign's calling window is a company-wide rule that
 * cannot answer the question for one contact. Both reference products put the
 * contact's own clock next to the number for exactly this reason.
 *
 * The rule here is that it says nothing rather than saying something wrong.
 * A zone is returned only when the number itself determines it:
 *
 *   - a country that has a single time zone (most of the world, India and the
 *     United Kingdom among them) - exact;
 *   - a North American number whose area code sits wholly inside one zone -
 *     exact;
 *   - anything else - unknown, and the screen shows nothing.
 *
 * Area codes that straddle two zones are deliberately absent from the table
 * below: half of Florida's 850 is Central and half is Eastern, and a clock
 * that is confidently an hour out is worse than no clock at all.
 */

import parsePhoneNumberFromString from 'libphonenumber-js';

export type ContactZone = {
  /** IANA zone, or '' when it could not be determined from the number. */
  zone: string;
  /** True only when the number itself fixes the zone. */
  known: boolean;
};

/* Countries whose whole territory keeps one clock. Only entries we are sure of;
   an absent country simply means "we do not claim to know". */
const SINGLE_ZONE_COUNTRY: Record<string, string> = {
  IN: 'Asia/Kolkata',
  GB: 'Europe/London',
  IE: 'Europe/Dublin',
  FR: 'Europe/Paris',
  DE: 'Europe/Berlin',
  NL: 'Europe/Amsterdam',
  BE: 'Europe/Brussels',
  IT: 'Europe/Rome',
  ES: 'Europe/Madrid',
  PT: 'Europe/Lisbon',
  CH: 'Europe/Zurich',
  AT: 'Europe/Vienna',
  SE: 'Europe/Stockholm',
  NO: 'Europe/Oslo',
  DK: 'Europe/Copenhagen',
  FI: 'Europe/Helsinki',
  PL: 'Europe/Warsaw',
  CZ: 'Europe/Prague',
  GR: 'Europe/Athens',
  TR: 'Europe/Istanbul',
  AE: 'Asia/Dubai',
  SA: 'Asia/Riyadh',
  QA: 'Asia/Qatar',
  KW: 'Asia/Kuwait',
  BH: 'Asia/Bahrain',
  OM: 'Asia/Muscat',
  IL: 'Asia/Jerusalem',
  PK: 'Asia/Karachi',
  BD: 'Asia/Dhaka',
  LK: 'Asia/Colombo',
  NP: 'Asia/Kathmandu',
  SG: 'Asia/Singapore',
  MY: 'Asia/Kuala_Lumpur',
  TH: 'Asia/Bangkok',
  VN: 'Asia/Ho_Chi_Minh',
  PH: 'Asia/Manila',
  HK: 'Asia/Hong_Kong',
  TW: 'Asia/Taipei',
  JP: 'Asia/Tokyo',
  KR: 'Asia/Seoul',
  CN: 'Asia/Shanghai',
  NZ: 'Pacific/Auckland',
  ZA: 'Africa/Johannesburg',
  NG: 'Africa/Lagos',
  KE: 'Africa/Nairobi',
  EG: 'Africa/Cairo',
  MA: 'Africa/Casablanca',
  GH: 'Africa/Accra',
};

/* North American area codes that sit wholly inside one zone. Mixed-zone codes
   are intentionally omitted - see the note at the top of this file. */
const NANP_ZONE: Record<string, string> = {};
const addCodes = (zone: string, codes: string) => {
  codes.split(/\s+/).filter(Boolean).forEach((code) => {
    NANP_ZONE[code] = zone;
  });
};

// Eastern
addCodes('America/New_York', `
  201 202 203 207 212 215 223 227 240 267 272 276 301 302 304 315 332 339 347 351
  363 401 410 412 413 434 443 445 475 484 508 516 518 540 551 570 571 585 603 607
  609 610 617 631 640 646 667 680 681 703 716 717 718 724 732 743 757 774 781 802
  804 814 838 845 848 856 857 860 862 878 908 914 917 929 934 959 973 978 980 984
`);
// Eastern, Canada
addCodes('America/Toronto', '226 249 289 343 365 416 437 519 548 613 647 683 705 742 807 905');
// Atlantic, Canada
addCodes('America/Halifax', '506 782 902');
addCodes('America/St_Johns', '709');
// Central
addCodes('America/Chicago', `
  205 214 217 218 224 225 251 256 262 270 281 309 312 314 316 318 320 325 331 334
  337 346 351 361 364 402 405 409 414 417 430 432 447 463 469 479 501 502 504 507
  512 515 531 534 539 563 573 580 601 605 612 615 618 620 630 636 641 651 660 662
  682 708 712 713 715 726 731 737 763 769 773 779 785 806 815 816 830 832 847 850
  870 872 901 903 913 915 918 920 931 936 940 952 956 972 979
`);
addCodes('America/Winnipeg', '204 431');
// Mountain
addCodes('America/Denver', '303 307 406 435 505 575 719 720 970 983');
addCodes('America/Edmonton', '403 587 780 825');
// Arizona keeps its own clock: no daylight saving.
addCodes('America/Phoenix', '480 520 602 623 928');
// Pacific
addCodes('America/Los_Angeles', `
  209 213 253 279 310 323 341 350 360 408 415 424 425 442 458 503 509 510 530 541
  559 562 564 619 626 628 650 657 661 669 707 714 725 747 760 762 769 775 805 818
  820 831 838 858 909 916 925 949 951 971
`);
addCodes('America/Vancouver', '236 250 604 672 778');
// Alaska and Hawaii
addCodes('America/Anchorage', '907');
addCodes('Pacific/Honolulu', '808');

/** The zone a phone number determines, or a "not known" answer. */
export const contactZone = (phone: unknown): ContactZone => {
  const raw = String(phone ?? '').trim();
  if (!raw) return { zone: '', known: false };

  const parsed = parsePhoneNumberFromString(raw.startsWith('+') ? raw : `+${raw}`);
  if (!parsed || !parsed.country) return { zone: '', known: false };

  if (parsed.country === 'US' || parsed.country === 'CA') {
    const national = parsed.nationalNumber?.toString() || '';
    const zone = NANP_ZONE[national.slice(0, 3)];
    return zone ? { zone, known: true } : { zone: '', known: false };
  }

  const zone = SINGLE_ZONE_COUNTRY[parsed.country];
  return zone ? { zone, known: true } : { zone: '', known: false };
};

/** "14:32" in the contact's own zone, or '' when the zone is not known. */
export const contactLocalTime = (phone: unknown, now: Date = new Date()): string => {
  const { zone, known } = contactZone(phone);
  if (!known) return '';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: zone,
    }).format(now);
  } catch {
    // An unknown zone name on this runtime is not worth a broken screen.
    return '';
  }
};

/** The hour of the day where the contact is, or null when not known. */
export const contactLocalHour = (phone: unknown, now: Date = new Date()): number | null => {
  const time = contactLocalTime(phone, now);
  if (!time) return null;
  const hour = Number(time.slice(0, 2));
  return Number.isFinite(hour) ? hour : null;
};

/**
 * Is it a reasonable hour to be ringing this person?
 *
 * A display hint only - the dialer's per-country rule is the real stop. The
 * floor is the widest window any rule we run allows (India, 07:00-22:00 local,
 * an owner decision of 14 Sep 2026), so the card never goes amber on a call
 * the dialer itself permits. Unknown zone means no opinion - never a warning
 * the agent cannot act on.
 */
export const isAwkwardHourForContact = (phone: unknown, now: Date = new Date()): boolean => {
  const hour = contactLocalHour(phone, now);
  if (hour === null) return false;
  return hour < 7 || hour >= 22;
};
