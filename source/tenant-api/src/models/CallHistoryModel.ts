
import { Model, DataTypes, Sequelize } from "sequelize";
import { CallsHistoryCreationAttributes, CallsHistoryInterface } from "./modelInterfaces/CallHistoryInterface";

class CallsHistory extends Model<CallsHistoryInterface, CallsHistoryCreationAttributes> implements CallsHistoryInterface {
    public id!: bigint;
    public xml_cdr_uuid!: string | null;
    public domain_name!: string | null;
    public accountcode!: string | null;
    public site_uuid!: string | null;
    public context!: string | null;
    public direction!: string | null;
    public contact_uuid!: string | null;
    public contact_firstname!: string | null;
    public contact_lastname!: string | null;
    public contact_name!: string | null;
    public caller_id_number!: string | null;
    public display_caller_number!: string | null;
    public caller_destination!: string | null;
    public destination_number!: string | null;
    public forward_type!:
        | "IVR"
        | "EXTENSION"
        | "PHONE"
        | "NUMBER"
        | "GROUP"
        | "DEPARTMENT"
        | "VOICEMAIL"
        | "CAMPAIGN"
        | "QUEUE"
        | "HANGUP"
        | "CONFERENCE"
        | "MESSAGE"
        | "VOICEMAILGROUP"
        | "AI"
        | null;
    public forward_value!: string | null;
    public forward_name!: string | null;
    public sipcall_id!: string | null;
    public sentiment!: string | null;
    public crm!: string | null;
    public sentiment_score!: number;
    public csat!: number | null;
    public keywords!: string | null;
    public contact_type!: string | null;
    public hold_time!: string | null;
    public b_leg_uuid!: string | null;
    public context_path!: string | null;
    public wrap_up_start_time!: string | null;
    public wrap_up_end_time!: string | null;
    public campaign_number_uuid!: string | null;
    public campaign_type!: string | null;
    public extension!: string | null;
    public did_name!: string | null;
    public members!: string | null;
    public is_voicemail!: boolean;
    public start_stamp!: Date;
    public answer_stamp!: Date | null;
    public end_stamp!: Date | null;
    public duration!: number;
    public recording_duration!: number;
    public is_missed!: boolean;
    public billsec!: number | null;
    public bridge_uuid!: string | null;
    public remote_media_ip!: string | null;
    public waitsec!: string | null;
    public digits_dialed!: string | null;
    public hangup_cause!: string | null;
    public cost!: number;
    public charge!: number;
    public destination_name!: string | null;
    public ai_session_id!: string | null;
    public ai_agent_id!: string | null;
    public recording_file!: string | null;
    public size!: string;
    public is_deleted!: "Y" | "N";
    public push_status!: "Y" | "N";
    public status!: string | null;
    public call_flow!: string | null;
    public transcript_file!: string | null;
    public seen_at!: Date | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

// Function to initialize the model with a dynamic Sequelize instance
export const initCallsHistoryModel = (sequelizeInstance: Sequelize) => {
    CallsHistory.init(
        {
            id: {
                type: DataTypes.BIGINT.UNSIGNED,
                autoIncrement: true,
                primaryKey: true,
            },
            xml_cdr_uuid: {
                type: DataTypes.STRING(36),
                allowNull: true,
            },
            domain_name: {
                type: DataTypes.STRING(50),
                allowNull: true,
            },
            accountcode: {
                type: DataTypes.STRING(50),
                allowNull: true,
            },
            site_uuid: {
                type: DataTypes.STRING(36),
                allowNull: true,
            },
            context: {
                type: DataTypes.STRING(20),
                allowNull: true,
            },
            direction: {
                type: DataTypes.STRING(10),
                allowNull: true,
            },
            contact_uuid: {
                type: DataTypes.STRING(36),
                allowNull: true,
            },
            contact_name: {
                type: DataTypes.STRING(30),
                allowNull: true,
            },
            caller_id_number: {
                type: DataTypes.STRING(16),
                allowNull: true,
            },
            display_caller_number: {
                type: DataTypes.STRING(16),
                allowNull: true,
            },
            caller_destination: {
                type: DataTypes.STRING(16),
                allowNull: true,
            },
            destination_number: {
                type: DataTypes.STRING(100),
                allowNull: true,
            },
            forward_type: {
                type: DataTypes.ENUM(
                    "IVR",
                    "EXTENSION",
                    "PHONE",
                    "NUMBER",
                    "GROUP",
                    "DEPARTMENT",
                    "VOICEMAIL",
                    "CAMPAIGN",
                    "QUEUE",
                    "HANGUP",
                    "CONFERENCE",
                    "MESSAGE",
                    "VOICEMAILGROUP",
                    "AI",
                ),
                allowNull: true,
            },
            forward_value: {
                type: DataTypes.STRING(40),
                allowNull: true,
            },
            forward_name: {
                type: DataTypes.STRING(25),
                allowNull: true,
            },
            sipcall_id: {
                type: DataTypes.STRING(40),
                allowNull: true,
            },
            sentiment: {
                type: DataTypes.STRING(15),
                allowNull: true,
            },
            crm: {
                type: DataTypes.STRING(15),
                allowNull: true,
            },
            sentiment_score: {
                type: DataTypes.DECIMAL(6, 2),
                allowNull: false,
                defaultValue: 0,
            },
            csat: {
                type: DataTypes.DECIMAL(15, 4),
                allowNull: true,
            },
            keywords: {
                type: DataTypes.STRING(100),
                allowNull: true,
            },
            contact_type: {
                type: DataTypes.STRING(100),
                allowNull: true,
            },
            hold_time: {
                type: DataTypes.STRING(100),
                allowNull: true,
            },
            b_leg_uuid: {
                type: DataTypes.STRING(40),
                allowNull: true,
            },
            context_path: {
                type: DataTypes.STRING(255),
                allowNull: true,
            },
            wrap_up_start_time: {
                type: DataTypes.STRING(50),
                allowNull: true,
            },
            wrap_up_end_time: {
                type: DataTypes.STRING(50),
                allowNull: true,
            },
            campaign_number_uuid: {
                type: DataTypes.STRING(36),
                allowNull: true,
            },
            campaign_type: {
                type: DataTypes.STRING(100),
                allowNull: true,
            },
            extension: {
                type: DataTypes.STRING(16),
                allowNull: true,
            },
            did_name: {
                type: DataTypes.STRING(20),
                allowNull: true,
            },
            members: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            is_voicemail: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: false,
            },
            start_stamp: {
                type: DataTypes.DATE,
                allowNull: false,
                defaultValue: DataTypes.NOW,
            },
            answer_stamp: {
                type: DataTypes.DATE,
                allowNull: true,
            },
            end_stamp: {
                type: DataTypes.DATE,
                allowNull: true,
            },
            duration: {
                type: DataTypes.INTEGER,
                allowNull: false,
                defaultValue: 0,
            },
            recording_duration: {
                type: DataTypes.INTEGER,
                allowNull: false,
                defaultValue: 0,
            },
            is_missed: {
                type: DataTypes.TINYINT,
                allowNull: false,
                defaultValue: 0,
            },
            billsec: {
                type: DataTypes.INTEGER,
                allowNull: true,
                defaultValue: 0,
            },
            bridge_uuid: {
                type: DataTypes.STRING(36),
                allowNull: true,
            },
            remote_media_ip: {
                type: DataTypes.STRING(20),
                allowNull: true,
            },
            waitsec: {
                type: DataTypes.STRING(10),
                allowNull: true,
            },
            digits_dialed: {
                type: DataTypes.STRING(10),
                allowNull: true,
            },
            hangup_cause: {
                type: DataTypes.STRING(20),
                allowNull: true,
            },
            cost: {
                type: DataTypes.DECIMAL(15, 3),
                allowNull: false,
                defaultValue: 0.0,
            },
            charge: {
                type: DataTypes.DECIMAL(15, 3),
                allowNull: false,
                defaultValue: 0.0,
            },
            destination_name: {
                type: DataTypes.STRING(50),
                allowNull: true,
            },
            ai_session_id: {
                type: DataTypes.STRING(100),
                allowNull: true,
            },
            ai_agent_id: {
                type: DataTypes.STRING(100),
                allowNull: true,
            },
            recording_file: {
                type: DataTypes.STRING(50),
                allowNull: true,
            },
            size: {
                type: DataTypes.STRING(20),
                allowNull: false,
                defaultValue: "0",
            },
            is_deleted: {
                type: DataTypes.ENUM("Y", "N"),
                allowNull: false,
                defaultValue: "N",
            },
            push_status: {
                type: DataTypes.ENUM("Y", "N"),
                allowNull: false,
                defaultValue: "N",
            },
            status: {
                type: DataTypes.STRING(30),
                allowNull: true,
            },
            call_flow: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            transcript_file: {
                type: DataTypes.STRING(52),
                allowNull: true,
            },
            seen_at: {
                type: DataTypes.DATE,
                allowNull: true,
            },
        },
        {
            sequelize: sequelizeInstance,
            tableName: "call_history",
            timestamps: true,
            createdAt: "start_stamp",
            updatedAt: false,
        },
    );

    return CallsHistory;
};

export default CallsHistory;
