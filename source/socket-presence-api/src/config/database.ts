import secret from "./secret";

export const dbConnection = {
  url: secret.DB_CONNECTION_STR,
  options: {
    dbName: secret.DB_NAME,
    // useNewUrlParser: true,
    // useUnifiedTopology: true,
  },
};
