import { DataTypes, Model, Sequelize } from "sequelize";

export class AiAgentIntegration extends Model {
  public id!: number;
  public uuid!: string;
  public company_uuid!: string;
  public agent_uuid!: string;
  public domain!: string;
  public type!: string;
  public status!: "active" | "inactive";
  public readonly created_at!: Date;
  public readonly updated_at!: Date;
  public readonly deleted_at!: Date | null;
}

export const initAiAgentIntegrationModel = (sequelizeInstance: Sequelize) => {
  AiAgentIntegration.init(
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
        allowNull: false,
      },
      domain: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      type: {
        type: DataTypes.STRING(50),
        allowNull: false,
        defaultValue: "custom",
      },
      status: {
        type: DataTypes.ENUM("active", "inactive"),
        allowNull: false,
        defaultValue: "active",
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
      tableName: "ai_agent_integrations",
      timestamps: true,
      createdAt: "created_at",
      updatedAt: "updated_at",
      paranoid: true,
      deletedAt: "deleted_at",
    },
  );

  return AiAgentIntegration;
};

export default AiAgentIntegration;
