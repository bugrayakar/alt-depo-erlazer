/*
 * Is Paneli - v0.5
 * SQLite-backed session store for express-session.
 * Implemented in-house (~60 lines) instead of pulling an extra
 * dependency, keeping the license surface minimal.
 *
 * Sessions live in the `sessions` table; expiry timestamps are ISO 8601
 * UTC strings, which compare correctly as plain strings.
 */

"use strict";

const { Store } = require("express-session");

class SqliteSessionStore extends Store {
  constructor(db, ttlHours) {
    super();
    this.db = db;
    this.ttlMs = ttlHours * 60 * 60 * 1000;

    this.stmtGet = db.prepare("SELECT data, expires_at FROM sessions WHERE sid = ?");
    this.stmtSet = db.prepare(
      "INSERT INTO sessions (sid, user_id, data, expires_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(sid) DO UPDATE SET user_id = excluded.user_id, " +
      "data = excluded.data, expires_at = excluded.expires_at"
    );
    this.stmtTouch = db.prepare("UPDATE sessions SET expires_at = ? WHERE sid = ?");
    this.stmtDestroy = db.prepare("DELETE FROM sessions WHERE sid = ?");
    this.stmtCleanup = db.prepare("DELETE FROM sessions WHERE expires_at < ?");

    /* Periodic cleanup of expired rows; unref keeps it from blocking exit. */
    const timer = setInterval(() => this.cleanup(), 15 * 60 * 1000);
    if (timer.unref) timer.unref();
  }

  expiryFromNow() {
    return new Date(Date.now() + this.ttlMs).toISOString();
  }

  get(sid, callback) {
    try {
      const row = this.stmtGet.get(sid);
      if (!row) return callback(null, null);
      if (row.expires_at < new Date().toISOString()) {
        this.stmtDestroy.run(sid);
        return callback(null, null);
      }
      callback(null, JSON.parse(row.data));
    } catch (err) {
      callback(err);
    }
  }

  set(sid, sessionData, callback) {
    try {
      const userId = sessionData.userId || null;
      this.stmtSet.run(sid, userId, JSON.stringify(sessionData), this.expiryFromNow());
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  /* Called on each request when `rolling` is on: implements the
     24-hour *idle* timeout by pushing the expiry forward. */
  touch(sid, sessionData, callback) {
    try {
      this.stmtTouch.run(this.expiryFromNow(), sid);
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  destroy(sid, callback) {
    try {
      this.stmtDestroy.run(sid);
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  cleanup() {
    try {
      this.stmtCleanup.run(new Date().toISOString());
    } catch (err) {
      /* Cleanup failures are non-fatal. */
    }
  }
}

module.exports = SqliteSessionStore;
