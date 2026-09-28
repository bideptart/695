import { Optional } from "sequelize";

export interface IDid {
  id?: number;
  uuid: string | null;
  company_uuid: string | null;
  site_uuid: string | null;
  user_uuid: string | null;
  did_order_id: string | null;
  did_id: string | null;
  package_uuid: string | null;
  identity_id: string | null;
  identity_address_id: string | null;
  created_by: string;
  did_number: string | null;
  did_state: string | null;
  did_country: string | null;
  did_city: string | null;
  did_name: string | null;
  buy_date: Date | null | string;
  renewal_date: Date | null | string;
  monthly_cost: number;
  setup_cost: number;
  type: "F" | "P" | "A" | string;
  did_type: "N" | "L" | "T" | "M" | string;
  is_fax_enabled?: boolean;
  forward_call_actions: string | null;
  outgoing_call_recording: string | null;
  settings: string | null;
  features: JSON | null;
  verification_status: string | null;
  did_status_response: JSON | null;
  status?: "A" | "D";
  created_at?: Date;
  updated_at?: Date;
  deleted_at?: Date | null;
  /** Who the number belongs to, derived from the routing blob (audit row 1.11). */
  owner_type?: string | null;
  owner_uuid?: string | null;
}

export interface IDidCreationAttributes
  extends Optional<
    IDid,
    | "uuid"
    | "user_uuid"
    | "site_uuid"
    | "forward_call_actions"
    | "outgoing_call_recording"
    | "settings"
    | "type"
    | "monthly_cost"
    | "setup_cost"
    | "created_at"
    | "updated_at"
    | "deleted_at"
    | "status"
  > { }


export interface IDidList {
  type: string;
  area?: string;
}

export interface IDid_WW {
  country_id?: string;
  country_iso?: string;
}
export interface IDidPrefix {
  country_iso?: string;
  region_id?: string;
}

export interface IDidReservationQuantity {
  sku_id: string;
  quantity: string;
  did_id: string; //did id
}
export interface IBillingDetails {
  packages_type: string;
  country_iso: string;
}


export interface IDidReservation {
  available_did_id: string[];
  country_iso: string;
}

export interface ICity extends IDid_WW {
  region_id?: string;
}

export interface IOwned extends ICity {
  name?: string;
  number?: string;
  awaiting_registration?: string;
  needs_registration?: string;
  did_id?: string;
  group_id?: string;
  city_id?: string;
  is_available?: string;
  prefix_id?: string;
  number_contains?: string;
  did_group_type?: string;
}
