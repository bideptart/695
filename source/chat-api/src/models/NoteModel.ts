import { Schema, model } from "mongoose";
import { NoteAttributes } from "./request/NoteAttributes";

const NoteSchema: Schema<NoteAttributes> = new Schema(
  {
    title: {
      type: String,
    },
    chatId: {
      type: String,
    },
    creatorId: {
      type: String,
    },
    receiverId: {
      type: [String],
    },
    noteData: {
      type: [{ type: Schema.Types.Mixed }],
      default: [],
    },
    metaData: {
      type: Object,
    },
    isPinned: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

export const NoteModel = model<NoteAttributes>("note", NoteSchema);
