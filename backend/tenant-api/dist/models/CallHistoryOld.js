"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CallHistoryModel = exports.CallHistory = void 0;
const sequelize_1 = require("sequelize");
class CallHistory extends sequelize_1.Model {
}
exports.CallHistory = CallHistory;
const CallHistoryModel = (sequelize) => {
    CallHistory.init({
        id: {
            type: sequelize_1.DataTypes.BIGINT.UNSIGNED,
            primaryKey: true,
            autoIncrement: false,
            allowNull: false,
        },
        xml_cdr_uuid: sequelize_1.DataTypes.STRING(36),
        domain_name: sequelize_1.DataTypes.STRING(50),
        accountcode: sequelize_1.DataTypes.STRING(50),
        site_uuid: sequelize_1.DataTypes.STRING(36),
        context: sequelize_1.DataTypes.STRING(20),
        direction: sequelize_1.DataTypes.STRING(10),
        contact_uuid: sequelize_1.DataTypes.STRING(36),
        contact_name: sequelize_1.DataTypes.STRING(30),
        caller_id_number: sequelize_1.DataTypes.STRING(16),
        display_caller_number: sequelize_1.DataTypes.STRING(16),
        caller_destination: sequelize_1.DataTypes.STRING(16),
        destination_number: sequelize_1.DataTypes.STRING(100),
        forward_type: sequelize_1.DataTypes.ENUM("IVR", "EXTENSION", "PHONE", "NUMBER", "GROUP", "DEPARTMENT", "VOICEMAIL", "CAMPAIGN", "QUEUE", "HANGUP", "CONFERENCE", "MESSAGE", "VOICEMAILGROUP"),
        forward_value: sequelize_1.DataTypes.STRING(40),
        forward_name: sequelize_1.DataTypes.STRING(25),
        sipcall_id: sequelize_1.DataTypes.STRING(40),
        sentiment: sequelize_1.DataTypes.STRING(15),
        sentiment_score: {
            type: sequelize_1.DataTypes.DECIMAL(5, 4),
            allowNull: true,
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
        extension: sequelize_1.DataTypes.STRING(16),
        did_name: sequelize_1.DataTypes.STRING(20),
        members: sequelize_1.DataTypes.TEXT,
        is_voicemail: {
            type: sequelize_1.DataTypes.TINYINT,
            allowNull: false,
            defaultValue: 0,
        },
        start_stamp: {
            type: sequelize_1.DataTypes.DATE,
            allowNull: false,
            defaultValue: sequelize_1.DataTypes.NOW,
        },
        answer_stamp: sequelize_1.DataTypes.DATE,
        end_stamp: sequelize_1.DataTypes.DATE,
        duration: {
            type: sequelize_1.DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0,
        },
        billsec: {
            type: sequelize_1.DataTypes.INTEGER,
            defaultValue: 0,
        },
        bridge_uuid: sequelize_1.DataTypes.STRING(36),
        remote_media_ip: sequelize_1.DataTypes.STRING(20),
        waitsec: sequelize_1.DataTypes.STRING(10),
        digits_dialed: sequelize_1.DataTypes.STRING(10),
        hangup_cause: sequelize_1.DataTypes.STRING(20),
        cost: {
            type: sequelize_1.DataTypes.DECIMAL(15, 3),
            allowNull: false,
            defaultValue: "0.000",
        },
        charge: {
            type: sequelize_1.DataTypes.DECIMAL(15, 3),
            allowNull: false,
            defaultValue: "0.000",
        },
        destination_name: sequelize_1.DataTypes.STRING(50),
        ai_session_id: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
        },
        ai_agent_id: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
        },
        recording_file: sequelize_1.DataTypes.STRING(50),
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
        status: sequelize_1.DataTypes.STRING(30),
        call_flow: sequelize_1.DataTypes.TEXT,
        transcript_file: sequelize_1.DataTypes.STRING(52),
        seen_at: sequelize_1.DataTypes.DATE,
    }, {
        sequelize, // Pass your sequelize instance
        tableName: "call_history",
        timestamps: false, // Set true if you have createdAt and updatedAt columns
    });
    return CallHistory;
};
exports.CallHistoryModel = CallHistoryModel;
//# sourceMappingURL=CallHistoryOld.js.map