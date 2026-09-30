import { inboxApiClient } from './inbox-axios';

export interface CannedResponseRecord {
  id: number;
  short_code: string;
  content: string;
}

export const listCannedResponses = (search?: string) =>
  inboxApiClient.get<{ success: boolean; data: CannedResponseRecord[] }>('/api/canned_responses', {
    params: search ? { search } : undefined,
  });

export const createCannedResponse = (payload: { short_code: string; content: string }) =>
  inboxApiClient.post<{ success: boolean; data: CannedResponseRecord }>('/api/canned_responses', {
    canned_response: payload,
  });

export const updateCannedResponse = (
  id: number,
  payload: { short_code: string; content: string },
) =>
  inboxApiClient.put<{ success: boolean; data: CannedResponseRecord }>(
    `/api/canned_responses/${id}`,
    { canned_response: payload },
  );

export const deleteCannedResponse = (id: number) =>
  inboxApiClient.delete(`/api/canned_responses/${id}`);
