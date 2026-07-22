/*
 * Is Paneli - v0.5
 * Stocks & qualities API.
 *
 * Permission matrix (spec):
 *   - add/remove stock movement: both roles
 *   - list qualities/stocks:     both roles (STAFF only sees visible rows)
 *   - add quality:               ADMIN
 *   - edit / delete / visibility of a stock record: ADMIN
 *
 * The critical threshold is a code constant (spec; default 1) and is
 * included in list responses so the UI never hard-codes it.
 *
 * Movement rows store snapshots (quality text, user name); history
 * survives quality/user/stock deletions. Old movements are never
 * deleted; the UI only receives the most recent 500.
 */

"use strict";

const express = require("express");
const db = require("./veritabani");
const { requireAuth, requireRole } = require("./kimlik");

const router = express.Router();
const adminOnly = [requireAuth, requireRole("ADMIN")];

/* Spec: threshold is a constant in code, default 1.
   Status is critical when quantity < threshold. */
const CRITICAL_STOCK_THRESHOLD = 1;

const MOVEMENTS_PER_PAGE = 15;
const MOVEMENTS_DISPLAY_LIMIT = 500;

/* ---------- Prepared statements ---------- */

const stmtQualities = db.prepare("SELECT id, name FROM qualities ORDER BY name");
const stmtQualityInsert = db.prepare("INSERT INTO qualities (name) VALUES (?)");

const stmtStocksAll = db.prepare(
  "SELECT s.id, s.quality_id, q.name AS quality, s.thickness, s.size, " +
  "s.quantity, s.is_visible FROM stocks s JOIN qualities q ON q.id = s.quality_id"
);
const stmtStocksVisible = db.prepare(
  "SELECT s.id, s.quality_id, q.name AS quality, s.thickness, s.size, " +
  "s.quantity, s.is_visible FROM stocks s JOIN qualities q ON q.id = s.quality_id " +
  "WHERE s.is_visible = 1"
);
const stmtStockGet = db.prepare(
  "SELECT s.*, q.name AS quality FROM stocks s JOIN qualities q ON q.id = s.quality_id WHERE s.id = ?"
);
const stmtStockFind = db.prepare(
  "SELECT * FROM stocks WHERE quality_id = ? AND thickness = ? AND size = ?"
);
const stmtStockInsert = db.prepare(
  "INSERT INTO stocks (quality_id, thickness, size, quantity) VALUES (?, ?, ?, ?)"
);
const stmtStockAddQty = db.prepare(
  "UPDATE stocks SET quantity = quantity + ?, updated_at = datetime('now') WHERE id = ?"
);
const stmtStockUpdate = db.prepare(
  "UPDATE stocks SET thickness = ?, size = ?, updated_at = datetime('now') WHERE id = ?"
);
const stmtStockVisibility = db.prepare(
  "UPDATE stocks SET is_visible = ?, updated_at = datetime('now') WHERE id = ?"
);
const stmtStockDelete = db.prepare("DELETE FROM stocks WHERE id = ?");

const stmtMovementInsert = db.prepare(
  "INSERT INTO stock_movements (user_name, type, quality, thickness, quantity) VALUES (?, ?, ?, ?, ?)"
);
const stmtMovementsRecent = db.prepare(
  "SELECT user_name, type, quality, thickness, quantity, created_at " +
  "FROM stock_movements ORDER BY id DESC LIMIT ?"
);

function isUniqueError(err) {
  return err && String(err.code || "").startsWith("SQLITE_CONSTRAINT");
}

/* ---------- Qualities ---------- */

router.get("/api/qualities", requireAuth, (req, res) => {
  res.json({ qualities: stmtQualities.all() });
});

router.post("/api/qualities", adminOnly, (req, res, next) => {
  try {
    const name = String(req.body.name || "").trim();
    if (name === "") return res.status(400).json({ error: "MISSING_FIELDS" });
    try {
      const info = stmtQualityInsert.run(name);
      res.status(201).json({ id: info.lastInsertRowid, name });
    } catch (err) {
      if (isUniqueError(err)) return res.status(409).json({ error: "QUALITY_EXISTS" });
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

/* ---------- Stocks ---------- */

router.get("/api/stocks", requireAuth, (req, res) => {
  const isAdminUser = req.currentUser.role === "ADMIN";
  const rows = (isAdminUser ? stmtStocksAll : stmtStocksVisible).all();
  res.json({ stocks: rows, critical_threshold: CRITICAL_STOCK_THRESHOLD });
});

/* Add/remove movement - both roles.
   ADD on an unknown quality+thickness+size creates the record;
   REMOVE requires an existing record and sufficient quantity. */
router.post("/api/stocks/movement", requireAuth, (req, res, next) => {
  try {
    const qualityId = parseInt(req.body.quality_id, 10);
    const thickness = Number(String(req.body.thickness || "").replace(",", "."));
    const size = String(req.body.size || "").trim();
    const quantity = parseInt(req.body.quantity, 10);
    const type = String(req.body.type || "");

    if (
      !Number.isInteger(qualityId) || Number.isNaN(thickness) || size === "" ||
      !Number.isInteger(quantity) || quantity <= 0 ||
      !["ADD", "REMOVE"].includes(type)
    ) {
      return res.status(400).json({ error: "MISSING_FIELDS" });
    }

    const quality = db.prepare("SELECT * FROM qualities WHERE id = ?").get(qualityId);
    if (!quality) return res.status(404).json({ error: "QUALITY_NOT_FOUND" });

    const applyMovement = db.transaction(() => {
      const existing = stmtStockFind.get(qualityId, thickness, size);

      if (type === "ADD") {
        if (existing) {
          stmtStockAddQty.run(quantity, existing.id);
        } else {
          stmtStockInsert.run(qualityId, thickness, size, quantity);
        }
      } else {
        if (!existing) {
          throw Object.assign(new Error("stock not found"), { api: "STOCK_NOT_FOUND" });
        }
        if (existing.quantity < quantity) {
          throw Object.assign(new Error("insufficient"), { api: "INSUFFICIENT_STOCK" });
        }
        stmtStockAddQty.run(-quantity, existing.id);
      }

      stmtMovementInsert.run(
        req.currentUser.name, type, quality.name, thickness, quantity
      );
    });

    try {
      applyMovement();
    } catch (err) {
      if (err.api === "STOCK_NOT_FOUND") return res.status(404).json({ error: err.api });
      if (err.api === "INSUFFICIENT_STOCK") return res.status(409).json({ error: err.api });
      throw err;
    }

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* Edit - ADMIN. Quality is locked by design: only thickness and size
   can change. A conflicting quality+thickness+size row -> 409. */
router.put("/api/stocks/:id", adminOnly, (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const stock = stmtStockGet.get(id);
    if (!stock) return res.status(404).json({ error: "NOT_FOUND" });

    const thickness = Number(String(req.body.thickness || "").replace(",", "."));
    const size = String(req.body.size || "").trim();
    if (Number.isNaN(thickness) || size === "") {
      return res.status(400).json({ error: "MISSING_FIELDS" });
    }

    try {
      stmtStockUpdate.run(thickness, size, id);
    } catch (err) {
      if (isUniqueError(err)) return res.status(409).json({ error: "STOCK_EXISTS" });
      throw err;
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* Visibility - ADMIN */
router.put("/api/stocks/:id/visibility", adminOnly, (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const stock = stmtStockGet.get(id);
    if (!stock) return res.status(404).json({ error: "NOT_FOUND" });
    const visible = req.body.is_visible === true || req.body.is_visible === 1;
    stmtStockVisibility.run(visible ? 1 : 0, id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* Delete - ADMIN (confirmation happens in the UI) */
router.delete("/api/stocks/:id", adminOnly, (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const stock = stmtStockGet.get(id);
    if (!stock) return res.status(404).json({ error: "NOT_FOUND" });
    stmtStockDelete.run(id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* ---------- Recent movements ---------- */
/* Old rows are never deleted; the UI only sees the latest 500,
   paged 15 at a time (spec). */
router.get("/api/stocks/movements", requireAuth, (req, res) => {
  const rows = stmtMovementsRecent.all(MOVEMENTS_DISPLAY_LIMIT);
  const totalPages = Math.max(1, Math.ceil(rows.length / MOVEMENTS_PER_PAGE));
  const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), totalPages);
  const start = (page - 1) * MOVEMENTS_PER_PAGE;
  res.json({
    movements: rows.slice(start, start + MOVEMENTS_PER_PAGE),
    page,
    total_pages: totalPages,
  });
});

module.exports = { router, CRITICAL_STOCK_THRESHOLD };
