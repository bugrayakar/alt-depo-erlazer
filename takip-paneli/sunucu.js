/*
 * Is Paneli - v0.5
 * Entry point. Fails fast on missing critical configuration.
 */

"use strict";

const config = require("./ayarlar");

if (!config.session.secret || config.session.secret.length < 16) {
  console.error(
    "SESSION_SECRET is missing or too short (min 16 chars). " +
    "Set it in the environment."
  );
  process.exit(1);
}

const app = require("./uygulama");

app.listen(config.port, () => {
  console.log("Is Paneli listening on port " + config.port);
});
