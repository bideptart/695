import axios, {AxiosError, InternalAxiosRequestConfig} from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {API_BASE_URL, ORG_ID_HEADER, ORG_ID_KEY, SESSION_KEY} from '@/config/env';

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    Accept: 'application/json',
    'Content-Type': 'application/json; charset=utf-8',
  },
});

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

api.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  const token = await AsyncStorage.getItem(SESSION_KEY);
  if (token) {
    config.headers.set('Authorization', `Bearer ${token}`);
  }
  const orgId = await AsyncStorage.getItem(ORG_ID_KEY);
  if (orgId) {
    config.headers.set(ORG_ID_HEADER, orgId);
  }
  return config;
});

api.interceptors.response.use(
  response => response,
  async (error: AxiosError) => {
    /* A 401 means the session is gone, not that this one screen failed. Signing
       out here stops every polling screen from queueing its own 401 behind this
       one — the web console had ten sessions doing exactly that for three hours
       before it added the same guard. */
    if (error.response?.status === 401) {
      await AsyncStorage.multiRemove([SESSION_KEY, ORG_ID_KEY]);
      onUnauthorized?.();
    }
    return Promise.reject(error);
  },
);

/* The API wraps results inconsistently across controllers — some return
   `{data:{result}}`, some `{result}`, some the object itself. Unwrapping in one
   place keeps that mess out of every screen. */
export const unwrap = <T,>(payload: any): T =>
  (payload?.data?.result ?? payload?.result ?? payload?.data ?? payload) as T;
