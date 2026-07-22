/*
 * Is Paneli - v0.5
 * Sign-in / sign-out routes and the auth guard middleware.
 *
 * The API returns canonical error codes; the frontend resolves them to
 * Turkish through the central dictionary. No Turkish text lives here.
 */

"use strict";

const express = require("express");
const argon2 = require("argon2");
const db = require("./veritabani");
const throttle = require("./deneme-siniri");
const totp = require("./iki-adim");

const router = express.Router();

const stmtUserByUsername = db.prepare("SELECT * FROM users WHERE username = ?");
const stmtUserById = db.prepare(
  "SELECT id, name, username, role, is_active FROM users WHERE id = ?"
);

/* POST /api/login  { username, password, totp? } */
router.post("/api/login", async (req, res, next) => {
  try {
    const username = String(req.body.username || "").trim();
    const password = String(req.body.password || "");
    const ip = req.ip || "";

    if (username === "" || password === "") {
      return res.status(400).json({ error: "MISSING_FIELDS" });
    }

    if (throttle.isThrottled(username, ip)) {
      return res.status(429).json({ error: "THROTTLED" });
    }

    const user = stmtUserByUsername.get(username);
    const passwordOk = user ? await argon2.verify(user.password_hash, password) : false;

    if (!user || !passwordOk) {
      throttle.record(username, ip, false);
      return res.status(401).json({ error: "INVALID_CREDENTIALS" });
    }

    if (user.is_active !== 1) {
      /* Valid credentials on a passive account: denied, but not counted
         as a brute-force failure. */
      throttle.record(username, ip, true);
      return res.status(403).json({ error: "ACCOUNT_PASSIVE" });
    }

    /* 2FA step - dormant while the central flag is off. */
    if (totp.isRequiredFor(user)) {
      if (!req.body.totp) {
        return res.status(401).json({ error: "TOTP_REQUIRED" });
      }
      if (!totp.verify(user, req.body.totp)) {
        throttle.record(username, ip, false);
        return res.status(401).json({ error: "TOTP_INVALID" });
      }
    }

    throttle.record(username, ip, true);

    /* Fresh session id on sign-in (session fixation defence). */
    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.userId = user.id;
      req.session.save((saveErr) => {
        if (saveErr) return next(saveErr);
        res.json({ ok: true });
      });
    });
  } catch (err) {
    next(err);
  }
});

/* POST /api/logout */
router.post("/api/logout", (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.json({ ok: true });
  });
});

/* GET /api/me - current user (id, name, username, role) */
router.get("/api/me", requireAuth, (req, res) => {
  res.json({ user: req.currentUser });
});

/* Guard for API routes: attaches req.currentUser or answers 401.
   Also re-checks is_active so deactivating a user kills live sessions. */
function requireAuth(req, res, next) {
  const userId = req.session && req.session.userId;
  if (!userId) {
    return res.status(401).json({ error: "UNAUTHENTICATED" });
  }
  const user = stmtUserById.get(userId);
  if (!user || user.is_active !== 1) {
    return req.session.destroy(() =>
      res.status(401).json({ error: "UNAUTHENTICATED" })
    );
  }
  req.currentUser = user;
  next();
}

/* Role guard: use after requireAuth. Per the permission matrix,
   destructive/administrative endpoints require ADMIN. */
function requireRole(role) {
  return (req, res, next) => {
    if (!req.currentUser || req.currentUser.role !== role) {
      return res.status(403).json({ error: "FORBIDDEN" });
    }
    next();
  };
}

module.exports = { router, requireAuth, requireRole };
