
import { Sequelize, DataTypes, Model } from "sequelize";

export class CallHistory extends Model {
  public id!: number;
  public xml_cdr_uuid!: string | null;
  public domain_name!: string | null;
  public accountcode!: string | null;
  public site_uuid!: string | null;
  public context!: string | null;
  public direction!: string | null;
  public contact_uuid!: string | null;
  public contact_name!: string | null;
  public caller_id_number!: string | null;
  public display_caller_number!: string | null;
  public caller_destination!: string | null;
  public destination_number!: string | null;
  public forward_type!: string | null;
  public forward_value!: string | null;
  public forward_name!: string | null;
  public sipcall_id!: string | null;
  public sentiment!: string | null;
  public sentiment_score!: string | null;
  public csat!: string | null;
  public keywords!: string | null;
  public contact_type!: string | null;
  public extension!: string | null;
  public did_name!: string | null;
  public members!: string | null;
  public is_voicemail!: boolean;
  public start_stamp!: Date;
  public answer_stamp!: Date | null;
  public end_stamp!: Date | null;
  public duration!: number;
  public billsec!: number | null;
  public bridge_uuid!: string | null;
  public remote_media_ip!: string | null;
  public waitsec!: string | null;
  public digits_dialed!: string | null;
  public hangup_cause!: string | null;
  public cost!: string;
  public charge!: string;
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

  public readonly createdAt!: Date; // Optional if not auto-managed
  public readonly updatedAt!: Date; // Optional if not auto-managed
}

export const CallHistoryModel = (sequelize: Sequelize): typeof CallHistory => {
  CallHistory.init(
    {
      id: {
        type: DataTypes.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: false,
        allowNull: false,
      },
      xml_cdr_uuid: DataTypes.STRING(36),
      domain_name: DataTypes.STRING(50),
      accountcode: DataTypes.STRING(50),
      site_uuid: DataTypes.STRING(36),
      context: DataTypes.STRING(20),
      direction: DataTypes.STRING(10),
      contact_uuid: DataTypes.STRING(36),
      contact_name: DataTypes.STRING(30),
      caller_id_number: DataTypes.STRING(16),
      display_caller_number: DataTypes.STRING(16),
      caller_destination: DataTypes.STRING(16),
      destination_number: DataTypes.STRING(100),
      forward_type: DataTypes.ENUM(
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
        "VOICEMAILGROUP"
      ),
      forward_value: DataTypes.STRING(40),
      forward_name: DataTypes.STRING(25),
      sipcall_id: DataTypes.STRING(40),
      sentiment: DataTypes.STRING(15),
      sentiment_score: {
        type: DataTypes.DECIMAL(5, 4),
        allowNull: true,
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
      extension: DataTypes.STRING(16),
      did_name: DataTypes.STRING(20),
      members: DataTypes.TEXT,
      is_voicemail: {
        type: DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 0,
      },
      start_stamp: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      answer_stamp: DataTypes.DATE,
      end_stamp: DataTypes.DATE,
      duration: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      billsec: {
        type: DataTypes.INTEGER,
        defaultValue: 0,
      },
      bridge_uuid: DataTypes.STRING(36),
      remote_media_ip: DataTypes.STRING(20),
      waitsec: DataTypes.STRING(10),
      digits_dialed: DataTypes.STRING(10),
      hangup_cause: DataTypes.STRING(20),
      cost: {
        type: DataTypes.DECIMAL(15, 3),
        allowNull: false,
        defaultValue: "0.000",
      },
      charge: {
        type: DataTypes.DECIMAL(15, 3),
        allowNull: false,
        defaultValue: "0.000",
      },
      destination_name: DataTypes.STRING(50),
      ai_session_id: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      ai_agent_id: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      recording_file: DataTypes.STRING(50),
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
      status: DataTypes.STRING(30),
      call_flow: DataTypes.TEXT,
      transcript_file: DataTypes.STRING(52),
      seen_at: DataTypes.DATE,
    },
    {
      sequelize, // Pass your sequelize instance
      tableName: "call_history",
      timestamps: false, // Set true if you have createdAt and updatedAt columns
    }
  );

  return CallHistory;
};
