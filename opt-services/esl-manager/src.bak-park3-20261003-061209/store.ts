import { configureStore, createSlice } from "@reduxjs/toolkit";
import JSONdb from "simple-json-db";
import { mkdirSync } from "fs";
import { join } from "path";

// Auto-create data directory in project root
export const dataDir = join(__dirname, "..", "data");
mkdirSync(dataDir, { recursive: true });

const callsdb = new JSONdb(join(dataDir, "calls.json"));
const memberdb = new JSONdb(join(dataDir, "confMember.json"));
const confdb = new JSONdb(join(dataDir, "conf.json"));
export const transcriptionDbPath = join(dataDir, "transcription.json");
const transcriptiondb = new JSONdb(transcriptionDbPath);

export const callSlice = createSlice({
  name: "calls",
  initialState: {
    bridgeCalls: callsdb.get("Calls") || [],
    conferenceMembers: memberdb.get("ConfMember") || [],
    conference: confdb.get("Conf") || [],
    transcription: transcriptiondb.get("Transcription") || [],
  },

  reducers: {
    addTranscription: (state, action) => {
      const newRecord = action.payload;
      const index = state.transcription.findIndex((t) => t.id === newRecord.id);

      if (index >= 0) {
        // Record exists, update it
        state.transcription[index] = {
          ...state.transcription[index],
          ...newRecord,
        };
      } else {
        // Record doesn't exist, add it
        state.transcription.push(newRecord);
      }

      // Persist to DB
      transcriptiondb.set("Transcription", state.transcription);
    },
    addCalls: (state, action) => {
      state.bridgeCalls.push(action.payload);
      callsdb.set("Calls", state.bridgeCalls);
    },
    removeCalls: (state, action) => {
      let index = state.bridgeCalls.findIndex(
        (call) => action.payload.callerUniqueId === call.callerUniqueId,
      );
      if (index > -1) {
        state.bridgeCalls.splice(index, 1);
      }
      callsdb.set("Calls", state.bridgeCalls);
    },
    addConf: (state, action) => {
      state.conference.push(action.payload);
      confdb.set("Conf", state.conference);
    },
    removeConf: (state, action) => {
      const array = state.conference.filter(
        (conf) => action.payload.callerUniqueId !== conf.callerUniqueId,
      );
      state.conference = array;
      confdb.set("Conf", state.conference);
    },
    addConfMember: (state, action) => {
      const existingMember = state.conferenceMembers.find(
        (member) =>
          member.uniqueId === action.payload.uniqueId &&
          member.confId === action.payload.confId,
      );

      if (!existingMember) {
        state.conferenceMembers.push(action.payload);
        memberdb.set("ConfMember", state.conferenceMembers);
        console.log(
          "Member added to store:",
          action.payload.userName,
          "in conf:",
          action.payload.confId,
        );
      } else {
        console.log(
          "Duplicate member prevented:",
          action.payload.userName,
          "already in conf:",
          action.payload.confId,
        );
      }
    },
    removeConfMember: (state, action) => {
      const array = state.conferenceMembers.filter(
        (member) => action.payload.uniqueId !== member.uniqueId,
      );
      state.conferenceMembers = array;
      memberdb.set("ConfMember", state.conferenceMembers);
    },
    updateConfMember: (state, action) => {
      const memberIndex = state.conferenceMembers.findIndex(
        (member) => action.payload.uniqueId === member.uniqueId,
      );
      if (memberIndex >= 0) {
        state.conferenceMembers[memberIndex] = {
          ...state.conferenceMembers[memberIndex],
          ...action.payload,
        };
        memberdb.set("ConfMember", state.conferenceMembers);
        console.log(
          "Member updated:",
          action.payload.userName,
          "speaker diarization index:",
          action.payload.speakerDiarizationIndex,
        );
      }
    },
  },
});

export const {
  addTranscription,
  addCalls,
  removeCalls,
  addConf,
  removeConf,
  addConfMember,
  removeConfMember,
  updateConfMember,
} = callSlice.actions;

export const store = configureStore({
  reducer: callSlice.reducer,
});
