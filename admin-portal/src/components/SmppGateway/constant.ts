// SMPP Gateway management -- option lists shared between index.tsx
// (table display) and UpsertSmppGateway.tsx (CustomSelect options).
// Values match SmppGateway::BIND_TYPES / SmppGateway::SYNC_STATUSES on
// the inbox-api side exactly (app/models/smpp_gateway.rb) -- these are
// wire values sent as-is, not just display labels.
export const BIND_TYPE_OPTIONS = [
  { id: "transceiver", label: "Transceiver", value: "transceiver" },
  { id: "transmitter", label: "Transmitter", value: "transmitter" },
  { id: "receiver", label: "Receiver", value: "receiver" },
];

export const SYNC_STATUS_LABEL: Record<string, string> = {
  pending: "Pending",
  synced: "Synced",
  failed: "Sync failed",
};

export const SYNC_STATUS_CLASSES: Record<string, string> = {
  pending: "text-grey-500",
  synced: "text-green-600",
  failed: "text-red-600",
};
