export const PER_OPTIONS = [
  { label: "Per seat", value: "seat" },
  { label: "Per number", value: "number" },
  { label: "Per brand", value: "brand" },
  { label: "Per device", value: "device" },
  { label: "Per account", value: "account" },
  { label: "Per GB", value: "GB" },
];

/* Same shape as Plans/constant.ts's PLAN_STATUS - the same "active by
   default, not deactivated" lesson applies to a catalogue row exactly as it
   did to a plan. */
export const ADDON_STATUS = {
  ACTIVE: "A",
  DEACTIVE: "D",
};

export const PurchasableOptions = [
  { label: "Yes - can be bought", value: true },
  { label: "No - shown, not sold here", value: false },
];

/* The three things a plan can say about one add-on. No row in
   addon_plan_overrides for a (addon, plan) pair means ADD_ON at the
   catalogue's own price - these three options are only ever exceptions. */
export const OverrideStateOptions = [
  { label: "Add-on (extra, at this price)", value: "ADD_ON" },
  { label: "Included (free on this plan)", value: "INCLUDED" },
  { label: "Not available on this plan", value: "NOT_AVAILABLE" },
];

export const addonInitialState = {
  addon_key: "",
  name: "",
  price: "",
  setup_fee: 0,
  per: PER_OPTIONS[0],
  max_qty: 0,
  purchasable: PurchasableOptions[0],
  reason: "",
  entitlement_key: "",
  grants: "",
  is_active: true,
  sort_order: 0,
};
