import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { toast, Slide, type TypeOptions } from 'react-toastify';
import { apiClient } from '@/services/api/axios';

/** Countries on the North American plan: the only ones the carrier's area-code list covers. */
export const NANPA_COUNTRIES = new Set(['US', 'CA']);
export const isNanpa = (iso?: string | null) => NANPA_COUNTRIES.has(String(iso || '').toUpperCase());

/** "+1 (213) 555-0100" for North America, "+44 20 7946 0000" elsewhere, the raw text if unreadable. */
export const formatDid = (value?: string | null): string => {
  const raw = String(value ?? '').trim();
  const digits = raw.replace(/\D/g, '');
  if (!digits) return raw;
  if (digits.length === 11 && digits.startsWith('1')) {
    const n = digits.slice(1);
    return `+1 (${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}`;
  }
  const parsed = parsePhoneNumberFromString(`+${digits}`);
  return parsed ? parsed.formatInternational() : raw;
};

/** A country name for a two-letter code, or the text as stored. */
export const countryName = (value?: string | null): string => {
  const text = String(value ?? '').trim();
  if (!/^[A-Za-z]{2}$/.test(text)) return text || 'Country not set';
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(text.toUpperCase()) || text.toUpperCase();
  } catch {
    return text.toUpperCase();
  }
};

/* The shared alert sits top-centre, over a dialog's close button. While one of
   these dialogs is open its messages go bottom-right instead. */
export const notify = (text: string, type: TypeOptions = 'success') => {
  toast.dismiss();
  return toast(text, { type, position: 'bottom-right', transition: Slide });
};

export type Entitlement = { total: number; used: number; remaining: number };

/** The included-number count of one seat (POST /api/didw/entitlement), or null when it cannot be read. */
export const fetchEntitlement = async (userUuid?: string): Promise<Entitlement | null> => {
  if (!userUuid) return null;
  try {
    const res: any = await apiClient({
      method: 'POST',
      url: '/api/didw/entitlement',
      data: { user_uuid: userUuid },
      hideToastOnError: true,
    } as any);
    const result = res?.data?.data?.result;
    if (!result || !Number.isFinite(Number(result.remaining))) return null;
    return { total: Number(result.total) || 0, used: Number(result.used) || 0, remaining: Number(result.remaining) };
  } catch {
    return null;
  }
};

export const includedNumberText = (entitlement: Entitlement | null | undefined): string | null => {
  if (!entitlement) return null;
  if (entitlement.remaining <= 0) return 'No included number left on this seat';
  return `${entitlement.remaining} included number${entitlement.remaining === 1 ? '' : 's'} left`;
};
