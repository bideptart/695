import { Icon } from "@/assets";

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

export const CALL_TYPE = [
  {
    label: "Inbound",
    value: "inbound",
  },
  {
    label: "Outbound",
    value: "outbound",
  },
  {
    label: "Missed",
    value: "missed",
  },
  {
    label: "Voicemail",
    value: "voicemail",
  },
];

export const STATUS_TYPE = [
  { label: "SUCCESS", value: "SUCCESS" },
  { label: "CANCEL", value: "CANCEL" },
  { label: "NO ANSWER", value: "NO ANSWER" },
  { label: "UNAVAILABLE", value: "UNAVAILABLE" },
  { label: "VOICEMAIL", value: "VOICEMAIL" },
  { label: "USER INVALID DESTINATION", value: "USER_INVALID_DESTINATION" },
  { label: "TRANSFER", value: "TRANSFER" },
  { label: "OTHER", value: "OTHER" },
];

export const filterFields = [
  {
    type: "number",
    key: "extension",
    placeholder: "Enter extension",
    maxLength: 4,
  },
  {
    type: "number",
    key: "destination_number",
    placeholder: "Enter DID number",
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
  // { type: "text", key: "from", placeholder: "Enter Name/Number" },
  {
    type: "select",
    key: "direction",
    placeholder: "Select Call Type",
    options: CALL_TYPE,
  },
  {
    type: "select",
    key: "status",
    placeholder: "Select Status",
    options: STATUS_TYPE,
  },
  {
    type: "date",
    key: "date",
    placeholder: "Select Date",
  },
];

export const CALL_DIRECTIONS = {
  Inbound: (
    <Icon
      name="CallIncoming"
      className="text-blue-700 xxl:w-5 xl:w-5 lg:w-4 md:w-4 sm:w-3 xs:w-3"
    />
  ),
  Outbound: (
    <Icon
      name="CallOutgoing"
      className="text-green-400 xxl:w-5 xl:w-5 lg:w-4 md:w-4 sm:w-3 xs:w-3"
    />
  ),
  Missed: (
    <Icon
      name="CallCancel"
      className="xxl:w-5 xl:w-5 lg:w-4 md:w-4 sm:w-3 xs:w-3 text-red-900"
    />
  ),
};

export const FORWARD_ICONS = {
  EXTENSION: <Icon name="Grid" className="w-5 h-5 text-grey-500" />,
  VOICEMAIL: (
    <Icon name="VoicemailLineIcon" className="w-5 h-5 text-grey-500" />
  ),
  IVR: <Icon name="PhoneCalling" className="w-5 h-5 text-grey-500" />,
  GROUP: <Icon name="DepartmentIcon" className="w-5 h-5 text-grey-500" />,
  MESSAGE: <Icon name="RiChatVoiceLine" className="w-5 h-5 text-grey-500" />,
  DEPARTMENT: <Icon name="UsersGroup" className="w-5 h-5 text-grey-500" />,
  QUEUE: <Icon name="CallQueue" className="w-5 h-5 text-grey-500" />,
  PHONE: <Icon name="FaPhone" className="w-5 h-5 text-grey-500" />,
  HANGUP: <Icon name="ImPhoneHangUp" className="w-5 h-5 text-grey-500" />,
};
