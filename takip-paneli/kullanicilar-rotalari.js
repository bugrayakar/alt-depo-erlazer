/*
 * Is Paneli - v0.5
 * User management API - ADMIN only (per the permission matrix).
 *
 * - Create: name, username, password, role.
 * - Update: name, username, role, active state; password only when a
 *   new one is provided (empty = unchanged).
 * - Delete: permanent, but the admin cannot delete their own account.
 *   Deleting a user also removes their live sessions. Movement history
 *   is untouched because it stores name snapshots, not foreign keys.
 */

"use strict";

const express = require("express");
const argon2 = require("argon2");
const db = require("./veritabani");
const { requireAuth, requireRole } = require("./kimlik");

const router = express.Router();
const adminOnly = [requireAuth, requireRole("ADMIN")];

const stmtList = db.prepare(
  "SELECT id, name, username, role, is_active FROM users ORDER BY name"
);
const stmtGet = db.prepare("SELECT * FROM users WHERE id = ?");
const stmtInsert = db.prepare(
  "INSERT INTO users (name, username, password_hash, role, is_active) VALUES (?, ?, ?, ?, 1)"
);
const stmtUpdate = db.prepare(
  "UPDATE users SET name = ?, username = ?, role = ?, is_active = ? WHERE id = ?"
);
const stmtUpdatePassword = db.prepare("UPDATE users SET password_hash = ? WHERE id = ?");
const stmtDelete = db.prepare("DELETE FROM users WHERE id = ?");
const stmtKillSessions = db.prepare("DELETE FROM sessions WHERE user_id = ?");

const ROLES = ["ADMIN", "STAFF"];

function isUniqueError(err) {
  return err && String(err.code || "").startsWith("SQLITE_CONSTRAINT");
}

router.get("/api/users", adminOnly, (req, res) => {
  res.json({ users: stmtList.all() });
});

router.post("/api/users", adminOnly, async (req, res, next) => {
  try {
    const name = String(req.body.name || "").trim();
    const username = String(req.body.username || "").trim();
    const password = String(req.body.password || "");
    const role = String(req.body.role || "");

    if (name === "" || username === "" || password === "" || !ROLES.includes(role)) {
      return res.status(400).json({ error: "MISSING_FIELDS" });
    }

    const hash = await argon2.hash(password, { type: argon2.argon2id });
    try {
      const info = stmtInsert.run(name, username, hash, role);
      res.status(201).json({ id: info.lastInsertRowid });
    } catch (err) {
      if (isUniqueError(err)) {
        return res.status(409).json({ error: "USERNAME_TAKEN" });
      }
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

router.put("/api/users/:id", adminOnly, async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const user = stmtGet.get(id);
    if (!user) return res.status(404).json({ error: "NOT_FOUND" });

    const name = String(req.body.name || "").trim();
    const username = String(req.body.username || "").trim();
    const role = String(req.body.role || "");
    const isActive = req.body.is_active === true || req.body.is_active === 1;
    const password = String(req.body.password || "");

    if (name === "" || username === "" || !ROLES.includes(role)) {
      return res.status(400).json({ error: "MISSING_FIELDS" });
    }

    try {
      stmtUpdate.run(name, username, role, isActive ? 1 : 0, id);
    } catch (err) {
      if (isUniqueError(err)) {
        return res.status(409).json({ error: "USERNAME_TAKEN" });
      }
      throw err;
    }

    if (password !== "") {
      const hash = await argon2.hash(password, { type: argon2.argon2id });
      stmtUpdatePassword.run(hash, id);
    }

    /* A user made passive loses their live sessions immediately. */
    if (!isActive) {
      stmtKillSessions.run(id);
    }

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.delete("/api/users/:id", adminOnly, (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (id === req.currentUser.id) {
      /* The admin cannot delete their own account (spec). */
      return res.status(403).json({ error: "CANNOT_DELETE_SELF" });
    }
    const user = stmtGet.get(id);
    if (!user) return res.status(404).json({ error: "NOT_FOUND" });

    stmtKillSessions.run(id);
    stmtDelete.run(id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = { router };
