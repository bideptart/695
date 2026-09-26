import { DataTypes, Model, Sequelize } from "sequelize";

export class AiKnowledgeBase extends Model {
  public id!: number;
  public uuid!: string;
  public company_uuid!: string;
  public name!: string;
  public source_type!: "text" | "url" | "pdf" | "website";
  public source_url!: string | null;
  public file_name!: string | null;
  public raw_text!: string | null;
  public metadata!: JSON | null;
  public status!: "processing" | "ready" | "failed";
  public readonly created_at!: Date;
  public readonly updated_at!: Date;
  public readonly deleted_at!: Date | null;
}

export const initAiKnowledgeBaseModel = (sequelizeInstance: Sequelize) => {
  AiKnowledgeBase.init(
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
      name: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      source_type: {
        type: DataTypes.ENUM("text", "url", "pdf", "website"),
        allowNull: false,
      },
      source_url: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      file_name: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
      raw_text: {
        type: DataTypes.TEXT("long"),
        allowNull: true,
      },
      metadata: {
        type: DataTypes.JSON,
        allowNull: true,
      },
      status: {
        type: DataTypes.ENUM("processing", "ready", "failed"),
        allowNull: false,
        defaultValue: "ready",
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
      tableName: "ai_knowledge_bases",
      timestamps: true,
      createdAt: "created_at",
      updatedAt: "updated_at",
      paranoid: true,
      deletedAt: "deleted_at",
    },
  );

  return AiKnowledgeBase;
};

export default AiKnowledgeBase;
