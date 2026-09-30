//@ts-nocheck

import { apiClient } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

export const getSmppGateways = (data) => {
  return apiClient({
    method: ROUTE.GET.METHOD,
    url: ROUTE.GET.URL,
    data,
  });
};

export const insertSmppGateway = (data) => {
  return apiClient({
    method: ROUTE.CREATE.METHOD,
    url: ROUTE.CREATE.URL,
    data,
  });
};

// `id` is pulled off the payload here (not passed as a second argument)
// so this can be handed to useMutation's mutationFn directly, same as
// updateCarrier -- the drawer form always includes `id` in what it saves
// when editing (see UpsertSmppGateway.tsx's onSubmit).
export const updateSmppGateway = ({ id, ...data }) => {
  return apiClient({
    method: ROUTE.UPDATE.METHOD,
    url: `${ROUTE.UPDATE.URL}/${id}`,
    data,
  });
};

export const deleteSmppGateway = (id = null) => {
  return apiClient({
    method: ROUTE.DELETE.METHOD,
    url: `${ROUTE.DELETE.URL}/${id}`,
  });
};

// Ephemeral bind test against whatever credentials are currently in the
// create/edit form -- does not create or touch any persisted row (see
// inbox-api's Api::Internal::SmppGatewaysController#test and
// mcm-repos/smpp-gateway's own POST /test).
export const testSmppGatewayConnection = (data) => {
  return apiClient({
    method: ROUTE.TEST.METHOD,
    url: ROUTE.TEST.URL,
    data,
  });
};

// Live runtime state (bound/connected/etc, keyed by gateway id) from
// mcm-repos/smpp-gateway's own GET /status -- joined onto the list rows
// client-side in index.tsx, not part of #getSmppGateways itself.
export const getSmppGatewayStatus = () => {
  return apiClient({
    method: ROUTE.STATUS.METHOD,
    url: ROUTE.STATUS.URL,
  });
};
