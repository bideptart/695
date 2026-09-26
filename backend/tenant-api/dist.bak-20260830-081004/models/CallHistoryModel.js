"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initCallsHistoryModel = void 0;
const sequelize_1 = require("sequelize");
class CallsHistory extends sequelize_1.Model {
}
// Function to initialize the model with a dynamic Sequelize instance
const initCallsHistoryModel = (sequelizeInstance) => {
    CallsHistory.init({
        id: {
            type: sequelize_1.DataTypes.BIGINT.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
        },
        xml_cdr_uuid: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        domain_name: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: true,
        },
        accountcode: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: true,
        },
        site_uuid: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        context: {
            type: sequelize_1.DataTypes.STRING(20),
            allowNull: true,
        },
        direction: {
            type: sequelize_1.DataTypes.STRING(10),
            allowNull: true,
        },
        contact_uuid: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        contact_name: {
            type: sequelize_1.DataTypes.STRING(30),
            allowNull: true,
        },
        caller_id_number: {
            type: sequelize_1.DataTypes.STRING(16),
            allowNull: true,
        },
        display_caller_number: {
            type: sequelize_1.DataTypes.STRING(16),
            allowNull: true,
        },
        caller_destination: {
            type: sequelize_1.DataTypes.STRING(16),
            allowNull: true,
        },
        destination_number: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
        },
        forward_type: {
            type: sequelize_1.DataTypes.ENUM("IVR", "EXTENSION", "PHONE", "NUMBER", "GROUP", "DEPARTMENT", "VOICEMAIL", "CAMPAIGN", "QUEUE", "HANGUP", "CONFERENCE", "MESSAGE", "VOICEMAILGROUP", "AI"),
            allowNull: true,
        },
        forward_value: {
            type: sequelize_1.DataTypes.STRING(40),
            allowNull: true,
        },
        forward_name: {
            type: sequelize_1.DataTypes.STRING(25),
            allowNull: true,
        },
        sipcall_id: {
            type: sequelize_1.DataTypes.STRING(40),
            allowNull: true,
        },
        sentiment: {
            type: sequelize_1.DataTypes.STRING(15),
            allowNull: true,
        },
        crm: {
            type: sequelize_1.DataTypes.STRING(15),
            allowNull: true,
        },
        sentiment_score: {
            type: sequelize_1.DataTypes.DECIMAL(6, 2),
            allowNull: false,
            defaultValue: 0,
        },
        csat: {
            type: sequelize_1.DataTypes.DECIMAL(15, 4),
            allowNull: true,
        },
        keywords: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
        },
        contact_type: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
        },
        hold_time: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
        },
        b_leg_uuid: {
            type: sequelize_1.DataTypes.STRING(40),
            allowNull: true,
        },
        context_path: {
            type: sequelize_1.DataTypes.STRING(255),
            allowNull: true,
        },
        wrap_up_start_time: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: true,
        },
        wrap_up_end_time: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: true,
        },
        campaign_number_uuid: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        campaign_type: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
        },
        extension: {
            type: sequelize_1.DataTypes.STRING(16),
            allowNull: true,
        },
        did_name: {
            type: sequelize_1.DataTypes.STRING(20),
            allowNull: true,
        },
        members: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        is_voicemail: {
            type: sequelize_1.DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
        },
        start_stamp: {
            type: sequelize_1.DataTypes.DATE,
            allowNull: false,
            defaultValue: sequelize_1.DataTypes.NOW,
        },
        answer_stamp: {
            type: sequelize_1.DataTypes.DATE,
            allowNull: true,
        },
        end_stamp: {
            type: sequelize_1.DataTypes.DATE,
            allowNull: true,
        },
        duration: {
            type: sequelize_1.DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0,
        },
        recording_duration: {
            type: sequelize_1.DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0,
        },
        is_missed: {
            type: sequelize_1.DataTypes.TINYINT,
            allowNull: false,
            defaultValue: 0,
        },
        billsec: {
            type: sequelize_1.DataTypes.INTEGER,
            allowNull: true,
            defaultValue: 0,
        },
        bridge_uuid: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        remote_media_ip: {
            type: sequelize_1.DataTypes.STRING(20),
            allowNull: true,
        },
        waitsec: {
            type: sequelize_1.DataTypes.STRING(10),
            allowNull: true,
        },
        digits_dialed: {
            type: sequelize_1.DataTypes.STRING(10),
            allowNull: true,
        },
        hangup_cause: {
            type: sequelize_1.DataTypes.STRING(20),
            allowNull: true,
        },
        cost: {
            type: sequelize_1.DataTypes.DECIMAL(15, 3),
            allowNull: false,
            defaultValue: 0.0,
        },
        charge: {
            type: sequelize_1.DataTypes.DECIMAL(15, 3),
            allowNull: false,
            defaultValue: 0.0,
        },
        destination_name: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: true,
        },
        ai_session_id: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
        },
        ai_agent_id: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
        },
        recording_file: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: true,
        },
        size: {
            type: sequelize_1.DataTypes.STRING(20),
            allowNull: false,
            defaultValue: "0",
        },
        is_deleted: {
            type: sequelize_1.DataTypes.ENUM("Y", "N"),
            allowNull: false,
            defaultValue: "N",
        },
        push_status: {
            type: sequelize_1.DataTypes.ENUM("Y", "N"),
            allowNull: false,
            defaultValue: "N",
        },
        status: {
            type: sequelize_1.DataTypes.STRING(30),
            allowNull: true,
        },
        call_flow: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        transcript_file: {
            type: sequelize_1.DataTypes.STRING(52),
            allowNull: true,
        },
        seen_at: {
            type: sequelize_1.DataTypes.DATE,
            allowNull: true,
        },
    }, {
        sequelize: sequelizeInstance,
        tableName: "call_history",
        timestamps: true,
        createdAt: "start_stamp",
        updatedAt: false,
    });
    return CallsHistory;
};
exports.initCallsHistoryModel = initCallsHistoryModel;
exports.default = CallsHistory;
//# sourceMappingURL=CallHistoryModel.js.map