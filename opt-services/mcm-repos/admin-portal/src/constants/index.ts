//@ts-nocheck
import moment from "moment";
import { DURATION_OPTIONS, STATUS_OPTIONS } from "../components/Company/constant";
import { DID_PACKAGE_TYPE, DID_TYPE } from "@/components/Rates/constant";
import CountryList from "@/data/countries.json";
export const COMPANY_FILTER_FIELDS = [
  {
    type: "text",
    key: "name",
    placeholder: "Enter company name",
    mainClasses: "w-full min-w-44",
  },
  {
    type: "select",
    key: "plan_status",
    placeholder: "Select Plan Status",
    mainClasses: "w-full min-w-44",
    options: STATUS_OPTIONS,
  },
  {
    type: "select",
    key: "plan_name",
    placeholder: "Select Plan Status",
    mainClasses: "w-full min-w-44",
    options: STATUS_OPTIONS,
  },
];

export const companyfilterFields = (planList: Array<any>) => {
  return [
    // {
    //   type: "text",
    //   key: "name",
    //   placeholder: "Enter company name",
    //   mainClasses: "w-full min-w-44",
    // },
    {
      type: "select",
      key: "plan_name",
      placeholder: "Select Plan",
      mainWidth: "w-1/4 min-w-44",
      options:
        planList.map((item) => ({
          label: item?.plan_name,
          value: item?.plan_name,
        })) || [],
    },
    {
      type: "select",
      key: "plan_status",
      placeholder: "Select Status",
      mainWidth: "w-1/4 min-w-44",
      options: STATUS_OPTIONS,
    },
    {
      type: "select",
      key: "plan_duration",
      placeholder: "Select Duration",
      mainWidth: "w-1/4 min-w-44",
      options: DURATION_OPTIONS,
    },
  ];
};

export const RATE_CARD_TYPE = [
  {
    id: "1",
    label: "Call",
    value: "CALL",
  },
  {
    id: "2",
    label: "SMS",
    value: "SMS",
  },
  {
    id: "3",
    label: "MMS",
    value: "MMS",
  },
  {
    id: "4",
    label: "FAX",
    value: "fax",
  },
];

export const CALL_CARD_TYPE = [
  {
    id: "1",
    label: "Mobile",
    value: "mobile",
  },
  {
    id: "2",
    label: "Landline",
    value: "landline",
  },
];

export const RATE_CARD_FILTER_FIELDS = [

  {
    type: "select",
    key: "service",
    placeholder: "Select Rate Card Type",
    mainWidth: "w-1/5",
    options: RATE_CARD_TYPE,
    search: false

  },

];

export const RATE_CALL_TYPE_FILTER = [

  {
    type: "select",
    key: "type",
    placeholder: "Select call Type",
    mainWidth: "w-1/5",
    options: CALL_CARD_TYPE,
    search: false

  },

];

export const DateFilterTypes = [
  { label: "Today", value: "Today" },
  { label: "Yesterday", value: "Yesterday" },
  { label: "Last 7 Days", value: "Last 7 Days" },
  { label: "Last 30 Days", value: "Last 30 Days" },
  { label: "This Month", value: "This Month" },
  { label: "Last Month", value: "Last Month" },
  { label: "Date Range", value: "Custom" },
  // { label: "Date/Time", value: "Custom Date/Time" },
];
export const handleDate = (value: string, customDate = {}, timeRange) => {
  if (!value) return;
  const todayDate = moment().format("YYYY-MM-DD");
  const yesterdayDate = moment().subtract(1, "days").format("YYYY-MM-DD");
  switch (value) {
    case "Today":
      return {
        from: moment(todayDate, "YYYY-MM-DD").format("YYYY-MM-DD"),
        to: moment(todayDate, "YYYY-MM-DD").format("YYYY-MM-DD"),
      };

    case "Yesterday":
      return {
        from: moment(yesterdayDate, "YYYY-MM-DD").format("YYYY-MM-DD"),
        to: moment(yesterdayDate, "YYYY-MM-DD").format("YYYY-MM-DD"),
      };

    case "Last 7 Days":
      return {
        from: moment().subtract(6, "days").startOf("day").format("YYYY-MM-DD"),
        to: moment().endOf("day").format("YYYY-MM-DD"),
      };

    case "Last 30 Days":
      return {
        from: moment().subtract(29, "days").startOf("day").format("YYYY-MM-DD"),
        to: moment().endOf("day").format("YYYY-MM-DD"),
      };

    case "This Month":
      return {
        from: moment().startOf("month").format("YYYY-MM-DD"),
        to: moment().endOf("month").format("YYYY-MM-DD"),
      };

    case "Last Month":
      return {
        from: moment()
          .subtract(1, "month")
          .startOf("month")
          .format("YYYY-MM-DD"),
        to: moment().subtract(1, "month").endOf("month").format("YYYY-MM-DD"),
      };

    case "Custom":
      return {
        from: customDate?.from
          ? moment(
            `${moment(customDate.from).format("YYYY-MM-DD")}`,
            "YYYY-MM-DD"
          ).format("YYYY-MM-DD")
          : "",
        to: customDate?.to
          ? moment(
            `${moment(customDate.to).format("YYYY-MM-DD")}`,
            "YYYY-MM-DD"
          ).format("YYYY-MM-DD")
          : "",
      };

    case "Custom Date/Time":
      return {
        from: customDate?.from
          ? moment(
            `${moment(customDate.from).format("YYYY-MM-DD")} ${timeRange.from
            }`,
            "YYYY-MM-DD"
          ).format("YYYY-MM-DD")
          : "",
        to: customDate?.to
          ? moment(
            `${moment(customDate.to).format("YYYY-MM-DD")} ${timeRange.to}`,
            "YYYY-MM-DD"
          ).format("YYYY-MM-DD")
          : "",
      };

    default:
      return { from: "", to: "" };
  }
};

export const dropdownDateInitialVal = {
  value: handleDate(null),
  date_type: null,
  dateOptions: DateFilterTypes,
};
export const dropdownDateInitialValToday = {
  value: handleDate("Today"),
  date_type: "Today",
  dateOptions: DateFilterTypes,
};
export const DID_NUMBER_FILTER_FIELDS = [
  {
    type: "text",
    key: "did_number",
    placeholder: "Enter DID Number",
    mainClasses: "w-full min-w-44",
  },
  {
    type: "select",
    key: "did_type",
    placeholder: "Select DID Type",
    mainWidth: "w-full min-w-44",
    options: DID_TYPE,
    search: false
  },
];

const meetingType = [
  {
    id: 1,
    label: "Instant",
    value: "INSTANT",
  },
  { id: 2, label: "Schedule", value: "SCHEDULED" },
];
const MEETING_STATUS = [
  {
    id: 1,
    label: "Pending",
    value: "PENDING",
  },
  { id: 2, label: "Start", value: "START" },
  { id: 3, label: "Completed", value: "COMPLETED" },
];
export const MEETINGS_FILTER_FIELDS = [
  // {
  //   type: "text",
  //   key: "email",
  //   placeholder: "Enter email",
  //   mainClasses: "w-full min-w-44",
  // },

  {
    type: "select",
    key: "type",
    placeholder: "Select type",
    mainWidth: "w-full max-w-44",
    options: meetingType,
    search: false
  },
  {
    type: "select",
    key: "status",
    placeholder: "Select status",
    // mainWidth: "w-full min-w-44",
    options: MEETING_STATUS,
    search: false
  },
  {
    type: "date",
    key: "date",
    placeholder: "Select Date",
    mainWidth: "w-full min-w-60",
    // options: MEETING_STATUS,
  },
];
const TOPUP_BILLING_STATUS = [
  { id: 1, label: "Success", value: "Completed" },
  { id: 2, label: "Failed", value: "Failed" },
];
export const TOPUP_BILLING = [
  {
    type: "text",
    key: "amount",
    placeholder: "Enter amount",
    mainClasses: "w-full max-w-44",
  },

  {
    type: "select",
    key: "status",
    placeholder: "Select status",
    mainWidth: "w-full max-w-44",
    options: TOPUP_BILLING_STATUS,
  },
];
export const SITE_FILTER = [
  {
    type: "text",
    key: "name",
    placeholder: "Enter name",
    mainClasses: "w-full min-w-44",
  },

  {
    type: "select",
    key: "country",
    placeholder: "Select country",
    mainWidth: "w-full min-w-44",
    options:
      CountryList.map((item) => ({
        label: item?.name,
        value: item?.name,
      })) || [],
  },
];

export const summaryData = [
  { label: "Failed Transactions", amount: 252, iconText: "57" },
  { label: "Successful Transactions", amount: 252, iconText: "57" },
  { label: "DID Purchased", amount: 252, iconText: "57" },
  { label: "Plan Purchased", amount: 252, iconText: "57" },
  { label: "Plan Renewal", amount: 252, iconText: "57" },
  { label: "DID Renewal", amount: 252, iconText: "57" },
  { label: "Auto Top up", amount: 252, iconText: "57" },
  { label: "Member Added", amount: 252, iconText: "57" },
  { label: "Plan Purchased", amount: 252, iconText: "57" },
  { label: "Member Renewal", amount: 252, iconText: "57" },
];



export const INITIAL_FEATURES = {
  ai: {
    access: {
      CHAT: true,
      VOICE: true
    },
    action: {
      agent: {
        add: true,
        edit: true,
        view: true,
        delete: true
      },
      domain: {
        add: true,
        edit: true,
        view: true,
        delete: true
      },
      knowledge_base: {
        add: true,
        edit: true,
        view: true,
        delete: true
      }
    },
    IS_SHOW: true
  },
  chat: {
    access: {
      CHAT_VIDEO: true,
      TEAM_MESSAGE: true,
      UPLOAD_FILES: true,
      DIRECT_MESSAGE: true
    },
    action: {
      add: true,
      edit: true,
      view: true,
      reply: true,
      delete: true,
      reaction: true,
      create_note: true,
      create_folder: true
    },
    IS_SHOW: true
  },
  video: {
    access: {
      CHAT: true,
      GRID_VIEW: true,
      RECORDING: true,
      RAISE_HAND: true,
      TEAM_INVITE: true,
      CONFERENCING: true,
      SHARED_VIDEO: true,
      TRANSCRIPTION: true,
      SCREEN_SHARING: true
    },
    action: {
      edit: true,
      view: true,
      create: true,
      delete: true,
      invite: true
    },
    IS_SHOW: true
  },
  billing: {
    action: {
      view: true,
      renew_plan: true,
      cancel_plan: true,
      change_plan: true,
      request_plan: true,
      invoice_download: true
    },
    IS_SHOW: true
  },
  contact: {
    action: {
      add: true,
      edit: true,
      view: true,
      delete: true
    },
    IS_SHOW: true
  },
  reports: {
    action: {
      sms: true,
      call: true,
      note: true,
      call_recording_listen: true,
      sms_report_permission: {
        all: false,
        team: false,
        himself: true
      },
      call_report_permission: {
        all: false,
        team: false,
        himself: true
      }
    },
    IS_SHOW: true
  },
  campaign: {
    lead: {
      action: {
        edit: true,
        view: true,
        create: true,
        delete: true
      }
    },
    access: {
      POWER_DIALER: true,
      PREDICTIVE_DIALER: true,
      PROGRESSIVE_DIALER: true
    },
    action: {
      add: true,
      edit: true,
      view: true,
      pause: true,
      delete: true,
      summary: true
    },
    script: {
      action: {
        edit: true,
        view: true,
        create: true,
        delete: true
      }
    },
    IS_SHOW: true,
    disposition: {
      action: {
        edit: true,
        view: true,
        create: true,
        delete: true
      }
    }
  },
  messages: {
    access: {
      FAX: true,
      MMS: true,
      SMS: true
    },
    action: {
      send_message: true,
      send_mms: true,
      send_fax: true
    },
    IS_SHOW: true
  },
  settings: {
    action: {
      greeting: {
        add: true,
        edit: true,
        view: true,
        delete: true,
        greeting_report_permission: {
          all: false,
          himself: true
        }
      }
    }
  },
  monitoring: {
    action: {
      view: true
    }
  },
  integration: {
    access: {
      ZOHO: true,
      ZAPIER: {
        mms: true,
        sms: true,
        google_sheet: true,
        google_contact: true
      },
      HUBSPOT: true
    },
    action: {
      view: true,
      action_performed: true
    },
    IS_SHOW: true
  },
  omni_channel: {
    access: {
      VIBER: true,
      FACEBOOK: true,
      TELEGRAM: true,
      WHATSAPP: true,
      INSTAGRAM: true,
      upload_files: true
    },
    action: {
      edit: true,
      send: true,
      view: true,
      reply: true,
      delete: true,
      add_team: true,
      reaction: true
    },
    IS_SHOW: true
  },
  calling_rates: {
    action: {
      view: true
    },
    IS_SHOW: true
  },
  account_setting: {
    SITE: {
      action: {
        add: true,
        edit: true,
        view: true,
        delete: true
      }
    },
    USER: {
      action: {
        add: true,
        edit: true,
        view: true,
        delete: true,
        is_call: true,
        is_chat: true
      }
    }
  },
  virtual_numbers: {
    action: {
      buy: true,
      view: true,
      release: true,
      assign_number: true,
      set_forwarding: true,
      remove_forwarding: true,
      update_forwarding: true
    }
  },
  monitoring_features: {
    access: {
      BARGE: true,
      HANGUP: true,
      LISTEN: true,
      WHISPER: true
    },
    action: {
      barge: true,
      hangup: true,
      listen: true,
      whisper: true
    },
    IS_SHOW: true
  },
  phone_system_action: {
    access: {
      IVR: true,
      QUEUE: true,
      DEPARTMENT: true,
      ANNOUNCEMENT: true
    },
    action: {
      add: true,
      edit: true,
      view: true,
      delete: true
    },
    IS_SHOW: true

  },
  advance_call_management: {
    access: {
      MERGE: true,
      REALTIME: true,
      TRANSFER: true,
      RECORDING: true,
      CONFERENCE: true,
      TRANSCRIPTION: true
    }
  }
}


export const typeMapForPlan: any = {
  MONTHLY: "monthly",
  // QUARTERLY: "quarter",
  // SIX_MONTH: "sixMonth",
  YEARLY: "year",
};

export const PLAN_OPTIONS = Object.entries(typeMapForPlan).map(
  ([key, value]) => ({
    label:
      key.slice(0, 1).toUpperCase() +
      key.slice(1).toLowerCase().replace(/_/g, " "),
    value: value,
  })
);

export const PLAN_TYPE_WEIGHT_MAP: Record<string, number> = {
  monthly: 1,
  quarter: 3,
  sixMonth: 6,
  year: 12,
};

const STATUS_TYPE = [
  { label: "Active", value: 1 },
  { label: "Inactive", value: 0 },
];
export const DIDPackagefilterFields = [

  {
    type: "select",
    key: "packages_type",
    placeholder: "Select DID Type",
    mainWidth: "w-full min-w-44",
    options: DID_PACKAGE_TYPE,
    search: false
  },
  {
    type: "select",
    key: "status",
    placeholder: "Select Status",
    mainWidth: "w-full min-w-44",
    options: STATUS_TYPE,
    search: false
  },
];
