"use strict";
module.exports = {
  up: async (queryInterface) => {
    await queryInterface.bulkInsert("ivrfiles", [
      {
        id: 1,
        uuid: "5b6ecf4c-4df2-43fe-b2c7-dd12f457824a",
        user_uuid: null,
        name: "Default VM",
        filename: "ad98d65d-fcf8-4d4d-bc77-ee1426c3433f.mp3",
        duration: "4",
        size: 26496,
        type: "voicemail",
      },
      {
        id: 2,
        uuid: "5b6ecf4c-4df2-43fe-b2c7-dd12f457824b",
        user_uuid: null,
        name: "Default Recording On",
        filename: "ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3",
        duration: "2",
        size: 26496,
        type: "voicemail",
      },
      {
        id: 3,
        uuid: "5b6ecf4c-4df2-43fe-b2c7-dd12f457824c",
        user_uuid: null,
        name: "Default Recording Off",
        filename: "ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3",
        duration: "2",
        size: 26496,
        type: "voicemail",
      },
      {
        id: 4,
        uuid: "5b6ecf4c-4df2-43fe-b2c7-dd12f457824d",
        user_uuid: null,
        name: "Default Recording",
        filename: "ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3",
        duration: "2",
        size: 26496,
        type: "voicemail",
      },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete("ivrfiles", null, {});
  },
};
