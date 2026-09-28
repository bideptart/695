import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { IAISettingsAttributes, AISettingsCreationAttributes } from "./request/IAISettingsAttributes";

class AISettings
  extends Model<IAISettingsAttributes, AISettingsCreationAttributes>implements IAISettingsAttributes
{
  static find(arg0: { where: { company_uuid: string; }; }) {
    throw new Error("Method not implemented.");
  }
  public id!: number;
  public company_uuid!: string | null;
  public agentId!: string | null;
  public created_by_uuid!: string | null;
  public name!: string | null;
  public type!: "AI_ASSISTANT" | "AI_BOT" | null;
  public created_at!: Date;
}

AISettings.init(
  {
    id: {
      type: DataTypes.INTEGER.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    
    company_uuid: {
      type: DataTypes.STRING(36),
      allowNull: true,
    },
    agentId: {
      type: DataTypes.STRING(36),
      allowNull: true,
    },
    created_by_uuid: {
      type: DataTypes.STRING(36),
      allowNull: true,
    },
    name: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    type: {
      type: DataTypes.ENUM("AI_ASSISTANT", "AI_BOT"),
      allowNull: true,
    },
    created_at: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    sequelize,
    tableName: "ai_settings",
    timestamps: false, // since only created_at exists, not updated_at
  }
);

export default AISettings;
