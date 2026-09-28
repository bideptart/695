import {
  AiChatAgentAttributes,
  AiChatAgentInterfaceAttributes,
} from "@/models/modelInterfaces/AiChatAgentInterface";
import { DataTypes, Model, Sequelize } from "sequelize";

export class AiChatAgent
  extends Model<AiChatAgentAttributes, AiChatAgentInterfaceAttributes>
  implements AiChatAgentAttributes
{
  public id!: number;
  public uuid!: string;
  public company_uuid!: string;
  public agent_uuid!: string | null;
  public integration_uuid!: string | null;
  public widgetKey!: string | null;
  public agentName!: string | null;
  public agentType!: string | null;
  public company!: string | null;
  public role!: string | null;
  public description!: string | null;
  public status!: "active" | "inactive";
  public systemPrompt!: string | null;
  public firstMessage!: string | null;
  public additionalSystemPrompt!: string | null;
  public widgetHeaderColor!: string | null;
  public widgetBubbleBackground!: string | null;
  public widgetBubbleTextColor!: string | null;
  public widgetIconColor!: string | null;
  public widgetSendButtonColor!: string | null;
  public widgetLoaderColor!: string | null;
  public language!: string | null;
  public agentVoice!: string | null;
  public useMessageExactly!: boolean;
  public text_uuid!: JSON | null;
  public url_uuid!: JSON | null;
  public pdf_uuid!: JSON | null;
  public site_uuid!: string | null;
  public did_uuid!: JSON | null;
  public forward_call_actions!: JSON | null;
  public readonly created_at!: Date;
  public readonly updated_at!: Date;
  public readonly deleted_at!: Date | null;
}

export const initAiChatAgentModel = (sequelizeInstance: Sequelize) => {
  AiChatAgent.init(
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      uuid: {
        type: DataTypes.STRING(36),
        defaultValue: DataTypes.UUIDV4,
        allowNull: false,
        unique: true,
      },
      company_uuid: {
        type: DataTypes.STRING(36),
        allowNull: false,
      },
      agent_uuid: {
        type: DataTypes.STRING(36),
        allowNull: true,
      },
      integration_uuid: {
        type: DataTypes.STRING(36),
        allowNull: true,
      },
      widgetKey: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      agentName: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      agentType: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      company: {
        type: DataTypes.STRING(100),
        allowNull: true,
        defaultValue: null,
      },
      role: {
        type: DataTypes.STRING(100),
        allowNull: true,
        defaultValue: null,
      },
      description: {
        type: DataTypes.STRING(255),
        allowNull: true,
        defaultValue: null,
      },
      status: {
        type: DataTypes.ENUM("active", "inactive"),
        allowNull: false,
        defaultValue: "active",
      },
      systemPrompt: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      additionalSystemPrompt: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      firstMessage: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      widgetHeaderColor: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      widgetBubbleBackground: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      widgetBubbleTextColor: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      widgetIconColor: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      widgetSendButtonColor: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      widgetLoaderColor: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      language: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      agentVoice: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      text_uuid: {
        type: DataTypes.JSON,
        allowNull: true,
        get() {
          const value = this.getDataValue("text_uuid");
          try {
            return value && typeof value === "string"
              ? JSON.parse(value)
              : value;
          } catch (e) {
            return value;
          }
        },
      },
      url_uuid: {
        type: DataTypes.JSON,
        allowNull: true,
        get() {
          const value = this.getDataValue("url_uuid");
          try {
            return value && typeof value === "string"
              ? JSON.parse(value)
              : value;
          } catch (e) {
            return value;
          }
        },
      },
      pdf_uuid: {
        type: DataTypes.JSON,
        allowNull: true,
        get() {
          const value = this.getDataValue("pdf_uuid");
          try {
            return value && typeof value === "string"
              ? JSON.parse(value)
              : value;
          } catch (e) {
            return value;
          }
        },
      },
      site_uuid: {
        type: DataTypes.STRING(36),
        allowNull: true,
      },
      did_uuid: {
        type: DataTypes.JSON,
        allowNull: true,
        get() {
          const value = this.getDataValue("did_uuid");
          try {
            return value && typeof value === "string"
              ? JSON.parse(value)
              : value;
          } catch (e) {
            return value;
          }
        },
      },
      useMessageExactly: {
        type: DataTypes.BOOLEAN,
        defaultValue: false,
      },
      forward_call_actions: {
        type: DataTypes.JSON,
        allowNull: true,
        get() {
          const value = this.getDataValue("forward_call_actions");
          try {
            return value && typeof value === "string"
              ? JSON.parse(value)
              : value;
          } catch (e) {
            return value;
          }
        },
      },
      created_at: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      updated_at: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      deleted_at: {
        type: DataTypes.DATE,
        allowNull: true,
        defaultValue: null,
      },
    },
    {
      sequelize: sequelizeInstance,
      tableName: "ai_chat_agents_new",
      timestamps: true,
      createdAt: "created_at",
      updatedAt: "updated_at",
      paranoid: true,
      deletedAt: "deleted_at",
      indexes: [
        {
          name: "idx_ai_chat_agents_widget_key",
          fields: ["widgetKey"],
        },
      ],
    },
  );

  return AiChatAgent;
};

export default AiChatAgent;
