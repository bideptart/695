//@ts-nocheck

import { apiClient } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

export const AiStatisticsList = (data) => {
  return apiClient({
    method: ROUTE.AI_STATISTICS_LIST.METHOD,
    url: ROUTE.AI_STATISTICS_LIST.URL,
    data,
  });
};

export const addPrompt = (data) => {
  return apiClient({
    method: ROUTE.ADD_PROMPT.METHOD,
    url: ROUTE.ADD_PROMPT.URL,
    data,
  });
};

export const updateAgent = (data) => {
  let url = ROUTE.UPDATE_AGENT.URL;
  if ("welcome_greeting" in data) {
    url = ROUTE.UPDATE_WELCOME_GREETING.URL;
  } else if ("voicePrompt" in data) {
    url = ROUTE.UPDATE_VOICE_PROMPT.URL;
  } else if ("chatPrompt" in data) {
    url = ROUTE.UPDATE_CHAT_PROMPT.URL;
  }

  return apiClient({
    method: "POST",
    url,
    data,
  });
};

export const CompanyUsagesList = (data) => {
  return apiClient({
    method: ROUTE.COMPANY_USAGES.METHOD,
    url: ROUTE.COMPANY_USAGES.URL,
    data,
  }).then((res) => {
    return {
      ...res,
      data: res?.data?.result || [],
      total: res?.data?.total || res?.data?.result?.length || 0,
    };
  });
};

export const VoiceList = (data) => {
  const payload = {
    page: data?.page,
    limit: data?.limit,
    search: data?.search,
  };

  if (data?.filter && Array.isArray(data.filter)) {
    payload.filter = data.filter.map((f) => {
      if (f.key === "enabled") {
        return {
          key: "enabled",
          value: f.value === "1" ? 1 : 0,
        };
      }
      return f;
    });
  }

  return apiClient({
    method: ROUTE.VOICE_LIST.METHOD,
    url: ROUTE.VOICE_LIST.URL,
    data: payload,
  }).then((res) => {
    return {
      ...res,
      data: res?.data?.result?.rows || [],
      total: res?.data?.total || res?.data?.result?.count || res?.data?.result?.total || res?.data?.result?.rows?.length || 0,
    };
  });
};

export const VoicePreview = (data) => {
  return apiClient({
    method: ROUTE.VOICE_PREVIEW.METHOD,
    url: ROUTE.VOICE_PREVIEW.URL,
    data,
  });
};

export const ToggleVoiceEnabled = (data) => {
  return apiClient({
    method: ROUTE.VOICE_ENABLED.METHOD,
    url: ROUTE.VOICE_ENABLED.URL,
    data,
  });
};
