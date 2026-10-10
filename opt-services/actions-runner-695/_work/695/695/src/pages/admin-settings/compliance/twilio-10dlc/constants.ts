/**
 * Twilio A2P 10DLC (inbox-api docs/sms-inbox-10dlc-plan.md, Phase 3) -- value
 * lists for the Compliance forms. Copied from inbox-api's Sms10dlc::Brand
 * constants (ported from Floatchat), so what the form offers is exactly what
 * Twilio's Trust Hub accepts.
 */
import type { Sms10dlcStatus, Sms10dlcProfileStatus } from '@/services/api/inbox-api';

export const INDUSTRIES = [
  'AGRICULTURE', 'AUTOMOTIVE', 'BANKING', 'CONSTRUCTION', 'CONSUMER', 'EDUCATION', 'ELECTRONICS',
  'ENERGY', 'ENGINEERING', 'FAST_MOVING_CONSUMER_GOODS', 'FINANCIAL', 'FINTECH', 'FOOD_AND_BEVERAGE',
  'GOVERNMENT', 'HEALTHCARE', 'HOSPITALITY', 'INSURANCE', 'JEWELRY', 'LEGAL', 'MANUFACTURING',
  'MEDIA', 'NOT_FOR_PROFIT', 'OIL_AND_GAS', 'ONLINE', 'PROFESSIONAL_SERVICES', 'RAW_MATERIALS',
  'REAL_ESTATE', 'RELIGION', 'RETAIL', 'TECHNOLOGY', 'TELECOMMUNICATIONS', 'TRANSPORTATION', 'TRAVEL',
];

export const BUSINESS_TYPES = [
  { value: 'private_company', label: 'Private company' },
  { value: 'public_company', label: 'Public company' },
  { value: 'non_profit', label: 'Non-profit' },
  { value: 'government', label: 'Government' },
];

export const BUSINESS_IDENTITIES = [
  { value: 'direct_customer', label: 'Direct customer' },
  { value: 'isv_reseller_or_partner', label: 'ISV, reseller or partner' },
  { value: 'unknown', label: 'Not sure' },
];

export const BUSINESS_REGIONS = ['USA_AND_CANADA', 'EUROPE', 'LATIN_AMERICA', 'ASIA', 'AFRICA', 'AUSTRALIA'];
export const REGISTRATION_ID_TYPES = ['EIN', 'CBN', 'CN', 'ACN', 'CIN', 'VAT', 'VATRN', 'RN', 'Other'];
export const JOB_POSITIONS = ['Director', 'GM', 'VP', 'CEO', 'CFO', 'General Counsel', 'Other'];

export const USE_CASES = [
  { value: 'customer_care', label: 'Customer care', hint: 'Support conversations, account questions' },
  { value: 'mixed', label: 'Mixed', hint: 'More than one kind of message from the same number' },
  { value: 'marketing', label: 'Marketing', hint: 'Promotions and offers to people who opted in' },
  { value: 'transactional', label: 'Account notifications', hint: 'Receipts, shipping and account alerts' },
  { value: 'two_factor_auth', label: 'Two-factor codes', hint: 'Login and verification codes' },
];

export const STATUS_LABEL: Record<Sms10dlcStatus, string> = {
  draft: 'Draft',
  pending: 'In review',
  approved: 'Approved',
  failed: 'Failed',
  suspended: 'Suspended',
};

export const PROFILE_STATUS_LABEL: Record<Sms10dlcProfileStatus, string> = {
  profile_draft: 'Not submitted',
  profile_pending: 'In review',
  profile_approved: 'Approved',
  profile_failed: 'Failed',
};

export const statusTone = (status?: string) => {
  if (status === 'approved' || status === 'profile_approved' || status === 'assigned') {
    return 'bg-green-100 text-green-700';
  }
  if (status === 'pending' || status === 'profile_pending') return 'bg-amber-100 text-amber-700';
  if (status === 'failed' || status === 'profile_failed' || status === 'suspended') {
    return 'bg-red-100 text-red-700';
  }
  return 'bg-gray-100 text-gray-600';
};

export const humanize = (value: string) =>
  value
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

export const apiErrorMessage = (error: any, fallback: string) =>
  error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || fallback;
