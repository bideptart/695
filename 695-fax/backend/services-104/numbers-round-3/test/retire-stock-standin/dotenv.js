"use strict";
/* A stand-in for dotenv, for retire-released-stock.test.sh: the sandbox's .env
   is not read, and no setting of the machine the test runs on is. */
exports.config = () => ({ parsed: {} });
