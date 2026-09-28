
import { Optional } from "sequelize";

export enum CreatedByEnum2 {
  ADMIN = 'ADMIN',
  COMPANY = 'COMPANY',
  SUPER_ADMIN = 'SUPER_ADMIN',
}

export enum SocketStatusEnum {
  ONLINE = 'online',
  HOLIDAY = 'holiday',
  AWAY = 'away',
  BUSY = 'busy',
  DND = 'dnd',
}

export interface IUser {
  id?: number;
  uuid?: string;
  company_uuid?: string;
  site_uuid?: string;
  role?: string;
  role_uuid?: string;
  custom_role_uuid?: string | null;
  first_name: string;
  last_name: string;
  email: string;
  password: string;
  job_title?: string;
  phone?: string;
  caller_id?: string | null;
  /** Included numbers per seat (AG1.2): granted by the plan / claimed so far. */
  did_entitlement_total?: number;
  did_entitlement_used?: number;
  extension?: number;
  timezone?: string;
  profile?: string;
  device_token?: string;
  device_type: "A" | "I" | "W" | "D";
  device_token_voip?: string;
  lang: "en" | string;
  status: "EXPIRED" | "ACTIVE" | "INACTIVE" | "PENDING" | "SUSPENDED";
  socket_status: SocketStatusEnum;
  holiday_start_date?: string | null;
  holiday_end_date?: string | null;
  settings?: string | object | null;
  notification_settings?: string | object | null;
  auto_recharge_setting?: string | object | null;
  low_balance_settings?: string | object | null;
  greetings?: string | object | null;
  call_forwarding?: string | object | null;
  permission?: JSON | null;
  created_by?: CreatedByEnum2;
  created_at: Date;
  updated_at: Date;
  last_login_at?: Date;
  deleted_at?: Date | null;
  auth?: object;
}

export interface UserCreationAttributes
  extends Optional<
    IUser,
    | "uuid"
    | "company_uuid"
    | "site_uuid"
    | "id"
    | "device_type"
    | "lang"
    | "status"
    | "socket_status"
    | "created_at"
    | "updated_at"
    | "deleted_at"
    | "timezone"
    | "role"
    | "role_uuid"
    | "custom_role_uuid"
    | "device_token"
    | "password"
    | "job_title"
    | "caller_id"
    | "extension"
    | "profile"
    | "device_type"
    | "device_token_voip"
    | "lang"
    | "status"
    | "socket_status"
    | "holiday_start_date"
    | "holiday_end_date"
    | "settings"
    | "notification_settings"
    | "greetings"
    | "call_forwarding"
    | "created_by"
    | "last_login_at"
    | "auth"
  > { }

export interface UserCompanyAttribute {
  plan_uuid: string;
  plan_lines: string;
  site_uuid: string
  did_id: string;
  licenses: number;
  plan_duration: number;
  caller_id: string;
  first_name: string;
  last_name: string;
  phone: string;
  email: string;
  company_name: string;
  company_address: string;
  company_city: string;
  company_state: string;
  company_country: string;
  company_postal_code: string;
  timezone?: string | null;
  payment: {
    amount: number;
    payment_method_id: any;
  };
  is_trial: string;
  is_direct?: string
  tax_calculation_id?: string
}
