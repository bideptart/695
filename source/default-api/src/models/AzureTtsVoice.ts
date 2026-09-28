import { DataTypes, Model, Optional } from "sequelize";
import { sequelize } from "@/config/database";

interface IAzureTtsVoiceAttributes {
    id: number;
    uuid: string;
    name: string;
    display_name: string;
    local_name: string;
    short_name: string;
    gender: string;
    locale: string;
    locale_name: string;
    sample_rate_hertz: number;
    voice_type: string;
    status: string;
    voice_tag_model_series: string[];
    voice_tag_source: string[];
    enabled: boolean,
    created_at: Date;
    updated_at: Date;
}

type AzureTtsVoiceCreationAttributes = Optional<
    IAzureTtsVoiceAttributes,
    | "id"
    | "uuid"
    | "voice_tag_model_series"
    | "voice_tag_source"
    | "created_at"
    | "updated_at"
>;

class AzureTtsVoice
    extends Model<IAzureTtsVoiceAttributes, AzureTtsVoiceCreationAttributes>
    implements IAzureTtsVoiceAttributes {
    public id!: number;
    public uuid!: string;
    public name!: string;
    public display_name!: string;
    public local_name!: string;
    public short_name!: string;
    public gender!: string;
    public locale!: string;
    public locale_name!: string;
    public sample_rate_hertz!: number;
    public voice_type!: string;
    public status!: string;
    public voice_tag_model_series!: string[];
    public voice_tag_source!: string[];
    public enabled!: boolean;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

AzureTtsVoice.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
        },
        uuid: {
            type: DataTypes.UUID,
            allowNull: false,
            defaultValue: DataTypes.UUIDV4,
            unique: true,
        },
        name: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },
        display_name: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },
        local_name: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },
        short_name: {
            type: DataTypes.STRING(255),
            allowNull: false,
            unique: true,
        },
        gender: {
            type: DataTypes.STRING(32),
            allowNull: false,
        },
        locale: {
            type: DataTypes.STRING(32),
            allowNull: false,
        },
        locale_name: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },
        sample_rate_hertz: {
            type: DataTypes.INTEGER.UNSIGNED,
            allowNull: false,
        },
        voice_type: {
            type: DataTypes.STRING(64),
            allowNull: false,
        },
        status: {
            type: DataTypes.STRING(64),
            allowNull: false,
        },
        voice_tag_model_series: {
            type: DataTypes.JSON,
            allowNull: false,
            defaultValue: [],
        },
        voice_tag_source: {
            type: DataTypes.JSON,
            allowNull: false,
            defaultValue: [],
        },
        enabled: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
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
    },
    {
        sequelize,
        tableName: "azure_tts_voices",
        modelName: "AzureTtsVoice",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    },
);

export default AzureTtsVoice;
