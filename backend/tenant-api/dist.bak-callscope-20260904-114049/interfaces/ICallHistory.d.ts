import { Optional } from "sequelize";
export interface ICallHistory {
    id?: number;
    xml_cdr_uuid: string;
    domain_name: string;
    accountcode: string | null;
    site_uuid: string | null;
    context: string | null;
    direction: string;
    caller_id_number: string;
    display_caller_number: string;
    destination_number: string;
    sipcall_id: string;
    extension: number;
    duration: number;
    billsec: number;
    is_voicemail: boolean;
    start_stamp?: Date;
    answer_stamp?: Date;
    end_stamp?: Date;
    created_at?: Date;
    updated_at?: Date;
}
export interface ICallHistoryCreationAttributes extends Optional<ICallHistory, "created_at" | "updated_at"> {
}
