/*
 * Is Paneli - v0.5
 * Central configuration. Everything is read from environment variables;
 * nothing security-sensitive is hard-coded.
 */

"use strict";

const path = require("path");

function bool(value, fallback) {
  if (value === undefined || value === "") return fallback;
  return String(value).toLowerCase() === "true";
}

function int(value, fallback) {
  const n = parseInt(value, 10);
  return Number.isNaN(n) ? fallback : n;
}

const DEFAULT_DB_PATH =
  process.env.DB_PATH || path.join(__dirname, "veri", "is-paneli.db");

const config = {
  port: int(process.env.PORT, 3000),

  /* SQLite file. Defaults to a "data" directory inside server/. */
  dbPath: DEFAULT_DB_PATH,

  session: {
    secret: process.env.SESSION_SECRET || "",
    ttlHours: int(process.env.SESSION_TTL_HOURS, 24), /* idle timeout */
  },

  /* Brute-force protection (approved addition):
     after `maxFailures` failed attempts for the same username+IP within
     `windowMinutes`, sign-in is blocked for `windowMinutes`. */
  loginThrottle: {
    maxFailures: int(process.env.LOGIN_MAX_FAILURES, 5),
    windowMinutes: int(process.env.LOGIN_WINDOW_MINUTES, 15),
  },

  /* Local file storage root. Default: a "files" directory next to the
     SQLite database. Never served statically; access goes through the
     session-protected API. */
  filesDir: process.env.FILES_DIR ||
    path.join(path.dirname(DEFAULT_DB_PATH), "files"),

  /* Upload size ceiling (memory-buffered, so keep it modest). */
  maxUploadMb: int(process.env.MAX_UPLOAD_MB, 25),

  /* Set true when the app is served over TLS. */
  cookieSecure: bool(process.env.COOKIE_SECURE, false),

  /* 2FA scaffold: fully prepared, kept OFF by this central flag.
     While false, no 2FA UI element is shown and no code is requested. */
  totpEnabled: bool(process.env.TOTP_ENABLED, false),
};

module.exports = config;
