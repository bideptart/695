import { DataTypes, Model, Sequelize } from "sequelize";

export class AiKnowledgeChunk extends Model {
  public id!: number;
  public uuid!: string;
  public company_uuid!: string;
  public knowledge_base_uuid!: string;
  public chunk_index!: number;
  public content!: string;
  public metadata!: JSON | null;
  public token_count!: number | null;
  public embedding_status!: "pending" | "indexed" | "failed";
  public vector_key!: string | null;
  public readonly created_at!: Date;
  public readonly updated_at!: Date;
  public readonly deleted_at!: Date | null;
}

export const initAiKnowledgeChunkModel = (sequelizeInstance: Sequelize) => {
  AiKnowledgeChunk.init(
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
      knowledge_base_uuid: {
        type: DataTypes.STRING(36),
        allowNull: false,
      },
      chunk_index: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
      },
      content: {
        type: DataTypes.TEXT("long"),
        allowNull: false,
      },
      metadata: {
        type: DataTypes.JSON,
        allowNull: true,
      },
      token_count: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
      },
      embedding_status: {
        type: DataTypes.ENUM("pending", "indexed", "failed"),
        allowNull: false,
        defaultValue: "pending",
      },
      vector_key: {
        type: DataTypes.STRING(255),
        allowNull: true,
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
      tableName: "ai_knowledge_chunks",
      timestamps: true,
      createdAt: "created_at",
      updatedAt: "updated_at",
      paranoid: true,
      deletedAt: "deleted_at",
    },
  );

  return AiKnowledgeChunk;
};

export default AiKnowledgeChunk;
