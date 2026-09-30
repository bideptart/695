export const STATUS_TABS = [
  { id: "all", name: "All" },
  { id: "pending", name: "Pending" },
  { id: "approved", name: "Approved" },
  { id: "rejected", name: "Rejected" },
];

export const RESOURCE_TABS = [
  { id: "entities", name: "DLT Entities" },
  { id: "senders", name: "Sender IDs" },
  { id: "templates", name: "Templates" },
];

export const RESOURCE_BY_NAME = {
  "DLT Entities": "entities",
  "Sender IDs": "senders",
  Templates: "templates",
};

export const STATUS_BY_NAME = {
  Pending: "pending",
  All: "all",
  Approved: "approved",
  Rejected: "rejected",
};

export const STATUS_CLASSES = {
  pending: "text-amber-600",
  approved: "text-green-600",
  rejected: "text-red-600",
};
