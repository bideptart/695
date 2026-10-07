export const features = [
  { name: "chat", label: "Chat" },
  { name: "campaign", label: "Campaign", showCustomSelect: true },
  { name: "video", label: "Video" },
  { name: "ivr", label: "IVR" },
  { name: "call_queue", label: "Call Queue" },
];

export const options = [
  {
    id: "1",
    label: "Buy",
    value: "buy",
  },
  {
    id: "2",
    label: "Sell",
    value: "sell",
  },
];

export const CarrierOptions = [
  {
    label: "No Call Carrier",
    value: "No Call Carrier",
  },
];

export const TAB = {
  PLAN_FEATURES: "Plan Features",
  TRIAL_FEATURES: "Trial Features",
};

export const SMSfilterFields = [
  {
    type: "number",
    key: "from",
    placeholder: "Enter Number from",
    mainClasses: "w-full max-w-56",
    maxLengthToValidate: 15,
    maxLength: 15,
  },
  {
    type: "number",
    key: "to",
    placeholder: "Enter Number to",
    mainClasses: "w-full max-w-56",
    maxLengthToValidate: 15,
    maxLength: 15,
  },

  {
    type: "search",
    key: "search",
    placeholder: "Search",
    mainClasses: "min-w-44",
    // maxLengthToValidate: 15,
    // maxLength: 15,
  },
  {
    type: "date",
    key: "date",
    placeholder: "Select date",
    mainClasses: "w-full max-w-56",
    // maxLengthToValidate: 15,
    // maxLength: 15,
  },
  // {
  //   type: 'select',
  //   key: 'ivr',
  //   label: 'IVR',
  //   placeholder: 'Select IVR',
  //   options: getIVRList?.map((ivr) => ({
  //     label: ivr?.name,
  //     value: ivr?.uuid,
  //   })),
  // },
];

export const SMSfilterFieldsCompany = [
  {
    type: "number",
    key: "from",
    placeholder: "Enter Number from",
    mainClasses: "w-full max-w-56",
    maxLengthToValidate: 15,
    maxLength: 15,
  },
  {
    type: "number",
    key: "to",
    placeholder: "Enter Number to",
    mainClasses: "w-full max-w-56",
    maxLengthToValidate: 15,
    maxLength: 15,
  },


  {
    type: "date",
    key: "date",
    placeholder: "Select date",
    mainClasses: "w-full max-w-56",
    // maxLengthToValidate: 15,
    // maxLength: 15,
  },

];
