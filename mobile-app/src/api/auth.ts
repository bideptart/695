import AsyncStorage from '@react-native-async-storage/async-storage';
import DeviceInfo from 'react-native-device-info';
import {api, unwrap} from './client';
import {APP_VERSION, DEVICE_TYPE, ORG_ID_KEY, SESSION_KEY} from '@/config/env';

export interface SipCredentials {
  wss_url: string;
  domain: string;
  extension: string;
  password: string;
}

export interface SessionUser {
  uuid?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  extension?: string;
  company_uuid?: string;
  sip_credentials?: SipCredentials;
  user_info?: {domain?: string; extension?: string};
  [key: string]: unknown;
}

export interface LoginResult {
  token: string;
  user: SessionUser;
  requiresOtp: boolean;
}

/* The push tokens are collected before login, not after, because the login
   request is the only place the platform accepts them. `AuthValidator` on the
   API takes `device_token`, `device_token_voip` and `device_id`, and REQUIRES
   `device_type`. Sending them later would mean the row exists with no way to
   reach this handset until the next sign-in. */
export interface DeviceRegistration {
  device_token?: string;
  device_token_voip?: string;
}

const readToken = (payload: any): string =>
  payload?.token ??
  payload?.access_token ??
  payload?.data?.token ??
  payload?.data?.result?.token ??
  '';

export async function login(
  email: string,
  password: string,
  device: DeviceRegistration = {},
): Promise<LoginResult> {
  const body: Record<string, unknown> = {
    email: email.trim(),
    password,
    device_type: DEVICE_TYPE,
    device_id: await DeviceInfo.getUniqueId(),
    version: APP_VERSION,
  };

  /* Joi marks both optional. Sending an empty string instead of omitting the
     key fails `string.base` validation on some builds, so only send what we
     actually have. */
  if (device.device_token) {
    body.device_token = device.device_token;
  }
  if (device.device_token_voip) {
    body.device_token_voip = device.device_token_voip;
  }

  const {data} = await api.post('/api/login', body);
  const result = unwrap<any>(data);
  const token = readToken(data) || readToken(result);

  /* Some accounts are configured to require a one-time code. The API answers
     200 with no token in that case — treating it as a failure would lock those
     users out of the app entirely. */
  if (!token) {
    return {token: '', user: result ?? {}, requiresOtp: true};
  }

  await persistSession(token, result);
  return {token, user: result, requiresOtp: false};
}

export async function verifyOtp(
  email: string,
  otp: string,
  device: DeviceRegistration = {},
): Promise<LoginResult> {
  const body: Record<string, unknown> = {
    email: email.trim(),
    otp,
    device_type: DEVICE_TYPE,
    device_id: await DeviceInfo.getUniqueId(),
    version: APP_VERSION,
  };
  if (device.device_token) {
    body.device_token = device.device_token;
  }
  if (device.device_token_voip) {
    body.device_token_voip = device.device_token_voip;
  }

  const {data} = await api.post('/api/verify-otp', body);
  const result = unwrap<any>(data);
  const token = readToken(data) || readToken(result);
  if (!token) {
    throw new Error('That code was not accepted. Please try again.');
  }
  await persistSession(token, result);
  return {token, user: result, requiresOtp: false};
}

async function persistSession(token: string, user: any): Promise<void> {
  const pairs: [string, string][] = [[SESSION_KEY, token]];
  const orgUuid = user?.company_uuid ?? user?.organization_uuid ?? '';
  if (orgUuid) {
    pairs.push([ORG_ID_KEY, String(orgUuid)]);
  }
  pairs.push(['session_user', JSON.stringify(user ?? {})]);
  await AsyncStorage.multiSet(pairs);
}

export async function restoreSession(): Promise<{token: string; user: SessionUser} | null> {
  const [token, raw] = await Promise.all([
    AsyncStorage.getItem(SESSION_KEY),
    AsyncStorage.getItem('session_user'),
  ]);
  if (!token) {
    return null;
  }
  try {
    return {token, user: raw ? JSON.parse(raw) : {}};
  } catch {
    return {token, user: {}};
  }
}

export async function logout(): Promise<void> {
  try {
    await api.post('/api/logout', {device_id: await DeviceInfo.getUniqueId()});
  } catch {
    /* A failed sign-out on the server must not strand the person signed in on
       the handset. Clear locally regardless. */
  }
  await AsyncStorage.multiRemove([SESSION_KEY, ORG_ID_KEY, 'session_user']);
}

/* Read the SIP account out of whichever shape the API returned it in. The web
   console reads `sip_credentials` and falls back to `user_info` for the domain,
   so the same two places are checked here. */
export function readSipCredentials(user: SessionUser | null): SipCredentials | null {
  const c = user?.sip_credentials;
  if (!c) {
    return null;
  }
  const domain = String(c.domain || user?.user_info?.domain || '').trim();
  const extension = String(c.extension || user?.user_info?.extension || '').trim();
  const wss = String(c.wss_url || '').trim();
  const password = String(c.password || '').trim();
  if (!domain || !extension || !password || !wss) {
    return null;
  }
  return {wss_url: wss, domain, extension, password};
}
