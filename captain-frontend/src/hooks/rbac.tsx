import { useUser } from './use-user';

type FeatureMap = Record<string, any>;

const asFeatureMap = (value: unknown): FeatureMap => {
  if (typeof value === 'string') {
    try {
      return asFeatureMap(JSON.parse(value));
    } catch {
      return {};
    }
  }

  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as FeatureMap)
    : {};
};

/**
 * Both company features and role permissions have used wrapped and unwrapped
 * shapes over time. Convert every supported response into the module map that
 * contains keys such as `chat`, `account_setting`, and `campaign`.
 */
export const extractPlanFeatures = (source: unknown): FeatureMap => {
  let current = asFeatureMap(source);

  // The current company response is `plan_features.plan_features`, while role
  // permissions are normally `permission.plan_features`.
  for (let depth = 0; depth < 3 && 'plan_features' in current; depth += 1) {
    current = asFeatureMap(current.plan_features);
  }

  const monitoringActions = asFeatureMap(
    asFeatureMap(current.monitoring_features).action,
  );

  // Keep older custom roles that used the misspelled key working while all
  // consumers use the canonical `whisper` key from the current response.
  if (!('whisper' in monitoringActions) && 'wishper' in monitoringActions) {
    return {
      ...current,
      monitoring_features: {
        ...asFeatureMap(current.monitoring_features),
        action: {
          ...monitoringActions,
          whisper: monitoringActions.wishper,
        },
      },
    };
  }

  return current;
};

// ---------------------------------------------------------------------------
// LOCAL DEV ONLY - DO NOT COMMIT AS ENABLED
// Forces every plan_features flag on so the console UI shows nothing locked,
// for working on UI without a correctly-provisioned local plan/company row.
// Gated behind a git-ignored env var (frontend/.env, itself in .gitignore) so
// this stays inert even if this file's diff is committed/pushed - the flag
// won't exist in any other environment. Toggle off by removing
// VITE_LOCAL_UNLOCK_ALL_FEATURES from your local frontend/.env.
const LOCAL_UNLOCK_ALL_FEATURES =
  import.meta.env.DEV && import.meta.env.VITE_LOCAL_UNLOCK_ALL_FEATURES === 'true';

// Truthy, infinitely-chainable placeholder for any plan_features sub-path we
// did not enumerate below (Boolean(x) is true for any object, and `in`/`?.`
// chains keep resolving instead of hitting undefined).
function truthyProxy(): any {
  return new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === Symbol.toPrimitive) return () => true;
        if (prop === 'valueOf') return () => true;
        if (prop === 'toString') return () => 'true';
        return truthyProxy();
      },
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true, value: true }),
      ownKeys: () => [],
    },
  );
}

// Wraps a known object so explicitly-listed keys behave normally (including
// Object.keys/values on them, for any UI that iterates a features sub-object)
// while any key NOT listed here falls back to the truthy proxy above, so a
// key this file's authors missed (or one added later) still reads as "on".
function withTruthyFallback(obj: FeatureMap): FeatureMap {
  return new Proxy(obj, {
    get(target, prop, receiver) {
      if (prop in target) {
        const val = Reflect.get(target, prop, receiver);
        return val && typeof val === 'object' ? withTruthyFallback(val) : val;
      }
      return truthyProxy();
    },
  });
}

const ALL_FEATURES_ENABLED_LOCAL: FeatureMap = withTruthyFallback({
  chat: {
    IS_SHOW: true,
    access: { TEAM_MESSAGE: true, DIRECT_MESSAGE: true },
    action: { add: true, edit: true, delete: true, reply: true, reaction: true, upload_files: true, view: true },
  },
  ai: {
    IS_SHOW: true,
    action: { view: true, agent: { view: true } },
  },
  channels: {
    IS_SHOW: true,
    action: { view: true, manage: true },
  },
  omni_channel: {
    access: {
      FACEBOOK: { IS_SHOW: true, action: { add_team: true, edit: true, delete: true, reply: true, reaction: true, upload_files: true } },
      WHATSAPP: { IS_SHOW: true, action: { add_team: true, edit: true, delete: true, reply: true, reaction: true, upload_files: true } },
      INSTAGRAM: { IS_SHOW: true, action: { add_team: true, edit: true, delete: true, reply: true, reaction: true, upload_files: true } },
    },
  },
  messages: {
    IS_SHOW: true,
    access: { FAX: true, MMS: true, SMS: true },
    action: { send_fax: true, send_message: true, send_mms: true },
  },
  video: {
    IS_SHOW: true,
    access: {
      CHAT: true, GRID_VIEW: true, RECORDIND: true, RAISE_HAND: true,
      TEAM_INVITE: true, CONFERENCING: true, MULTI_INVITE: true,
      TRANSCRIPTION: true, SCREEN_SHARING: true,
    },
    action: { view: true },
  },
  campaign: {
    IS_SHOW: true,
    action: { view: true, add: true, edit: true, delete: true },
  },
  account_setting: {
    access: {
      USER: { IS_SHOW: true, action: { add: true, edit: true, delete: true, assign_number: true, is_call: true, is_chat: true, view: true } },
      SITE: { IS_SHOW: true, action: { add: true, edit: true, delete: true } },
      PROFILE: { IS_SHOW: true, action: { edit: true } },
    },
  },
  billing: {
    access: {
      PLAN: { IS_SHOW: true, action: { change_plan: true, request_plan: true } },
      INVOICE: { IS_SHOW: true },
      PURCHASE: { IS_SHOW: true },
      AUTO_RECHARGE: { IS_SHOW: true },
    },
  },
  reports: {
    IS_SHOW: true,
    access: {
      CALL_LOG: {
        IS_SHOW: true,
        action: { call: true, sms: true, call_recording_listen: true },
        call_report_permission: { all: true, himself: true, team: true },
      },
      SMS_LOG: { IS_SHOW: true, sms_report_permission: { all: true } },
    },
  },
  settings: {
    access: { PHONE: true, VIDEO: true, GENERAL: true, GREETING: true, NOTIFICATION: true, AUTO_RECHARGE: true },
  },
  integration: {
    access: { CRM: true, ZOHO: true, ZAIPER: true, IS_SHOW: true },
  },
  phone_system: {
    access: { IVR: true, PHONE: true, QUEUE: true, CAMPAIGN: true, AUTODIALER: true, DEPARTMENT: true },
  },
  phone_system_action: {
    access: {
      IVR: { IS_SHOW: true, action: { add: true, edit: true, delete: true } },
      QUEUE: { IS_SHOW: true, action: { add: true, edit: true, delete: true } },
      DEPARTMENT: { IS_SHOW: true, action: { add: true, edit: true, delete: true } },
    },
    action: { view: true },
  },
  auto_dialer: {
    access: {
      POWER_DIALER: { IS_SHOW: true, action: { add: true, edit: true, delete: true, pause: true, summery: true } },
      PREDICTIVE_DIALER: { IS_SHOW: true, action: { add: true, edit: true, delete: true, pause: true, summery: true } },
    },
  },
  calling_rates: {
    IS_SHOW: true,
    access: { INBOUND_RATES: true, OUTBOUND_RATES: true },
  },
  virtual_numbers: {
    access: {
      VIRTUAL_NUMBER: {
        IS_SHOW: true,
        action: { buy: true, assign_number: true, set_forwarding: true, update_forwarding: true, remove_forwarding: true },
        LOCAL: true,
        TOLL_FREE: true,
      },
    },
  },
  advance_call_management: {
    access: { REALTIME: true, TRANSFER: true, RECORDING: true, CONFERENCE: true, TRANSCRIPTION: true, CALL_DIALER: true },
  },
  monitoring_features: {
    access: { ALL_CALLS: true, DEPARTMENT: true, CALL_QUEUE: true },
    action: { barge: true, whisper: true, wishper: true, listen: true, hangup: true },
  },
  contact: {
    IS_SHOW: true,
    action: { add: true, edit: true, delete: true, view: true },
  },
});
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------

export const useCompanyFeatures = () => {
  const { user } = useUser();
  const { user_info, company_info } = user || {};
  const IS_ADMIN = user_info?.role === 'ADMIN';
  const companyPlanFeatures = extractPlanFeatures(company_info?.plan_features);
  const rolePermission =
    user_info?.custom_role_data?.permission ??
    user_info?.role_data?.permission ??
    user_info?.permission;
  const rolePlanFeatures = extractPlanFeatures(rolePermission);
  const planFeatures = LOCAL_UNLOCK_ALL_FEATURES
    ? ALL_FEATURES_ENABLED_LOCAL
    : IS_ADMIN ? companyPlanFeatures : rolePlanFeatures;
  const effectiveCompanyPlanFeatures = LOCAL_UNLOCK_ALL_FEATURES
    ? ALL_FEATURES_ENABLED_LOCAL
    : companyPlanFeatures;

  return {
    features: { plan_features: planFeatures },
    companyFeatures: { plan_features: effectiveCompanyPlanFeatures },
    planFeatures,
    companyPlanFeatures: effectiveCompanyPlanFeatures,
    user_info,
    user,
    IS_ADMIN,
  };
};
