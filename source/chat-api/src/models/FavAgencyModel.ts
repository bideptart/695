import { model, Schema } from "mongoose";
import { FavAgencyAttributes } from "./request/FavAgencyAttributes";

const FavAgencySchema: Schema<FavAgencyAttributes> = new Schema(
    {
        userId: {
            type: String,
            default: null,
        },
        agencies: {
            type: [String],
            default: [],
        }
    },
    {
        timestamps: true,
    }
)

export const FavAgencyModel = model<FavAgencyAttributes>("favorite_agency", FavAgencySchema);