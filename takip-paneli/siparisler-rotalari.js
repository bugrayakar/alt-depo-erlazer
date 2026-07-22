/*
 * Is Paneli - v0.5
 * Orders API.
 *
 * Permission matrix (spec):
 *   - create / edit / status forward / status back / stock deduction: both roles
 *   - delete: ADMIN
 *
 * Status flow: NEW -> PREPARING -> READY -> DELIVERED (one step at a
 * time, forwards or backwards). DELIVERED orders leave the active list
 * and live in the archive; selecting the DELIVERED status filter pulls
 * them into results (spec).
 *
 * Stock deduction: never automatic on creation (spec). The deduction
 * endpoint decrements the matching stock record inside a transaction
 * and writes a stock movement, so the Stocks page history shows it.
 *
 * Status changes are written to the database inside a transaction with
 * their movement row. (The e-mail notification feature was removed; the
 * server makes no outbound connections.)
 *
 * Movement rows store company/product/user-name snapshots; history
 * survives deletions. The UI receives at most the latest 500 rows.
 */

"use strict";

const express = require("express");
const db = require("./veritabani");
const { requireAuth, requireRole } = require("./kimlik");
const storage = require("./depo");

const router = express.Router();

const STATUS_FLOW = ["NEW", "PREPARING", "READY", "DELIVERED"];

const MOVEMENTS_PER_PAGE = 15;
const MOVEMENTS_DISPLAY_LIMIT = 500;

/* ---------- Prepared statements ---------- */

const ORDER_FIELDS =
  "id, company, product, quality, thickness, size, quantity, price, status, " +
  "note, deduction_status, created_by_name, " +
  "created_at, updated_at, " +
  "(SELECT COUNT(*) FROM order_files f WHERE f.order_id = orders.id) AS file_count";

const stmtOrderGet = db.prepare(`SELECT ${ORDER_FIELDS} FROM orders WHERE id = ?`);
const stmtOrderInsert = db.prepare(
  "INSERT INTO orders (company, product, quality, thickness, size, quantity, " +
  "price, note, created_by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
);
const stmtOrderUpdate = db.prepare(
  "UPDATE orders SET company = ?, product = ?, quality = ?, thickness = ?, " +
  "size = ?, quantity = ?, price = ?, note = ?, " +
  "updated_at = datetime('now') WHERE id = ?"
);
const stmtOrderStatus = db.prepare(
  "UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?"
);
const stmtOrderDeduction = db.prepare(
  "UPDATE orders SET deduction_status = ?, updated_at = datetime('now') WHERE id = ?"
);
const stmtOrderDelete = db.prepare("DELETE FROM orders WHERE id = ?");

const stmtMovementInsert = db.prepare(
  "INSERT INTO order_movements (order_id, user_name, type, company, product, " +
  "from_status, to_status) VALUES (?, ?, ?, ?, ?, ?, ?)"
);
const stmtMovementsRecent = db.prepare(
  "SELECT user_name, type, company, product, from_status, to_status, created_at " +
  "FROM order_movements ORDER BY id DESC LIMIT ?"
);

const stmtStockFindByNames = db.prepare(
  "SELECT s.* FROM stocks s JOIN qualities q ON q.id = s.quality_id " +
  "WHERE q.name = ? AND s.thickness = ? AND s.size = ?"
);
const stmtStockDecrement = db.prepare(
  "UPDATE stocks SET quantity = quantity - ?, updated_at = datetime('now') WHERE id = ?"
);
const stmtStockMovementInsert = db.prepare(
  "INSERT INTO stock_movements (user_name, type, quality, thickness, quantity) " +
  "VALUES (?, 'REMOVE', ?, ?, ?)"
);

/* ---------- Helpers ---------- */

function parseOrderBody(body) {
  const company = String(body.company || "").trim();
  const product = String(body.product || "").trim();
  const quality = String(body.quality || "").trim();
  const thickness = Number(String(body.thickness || "").replace(",", "."));
  const size = String(body.size || "").trim();
  const quantity = parseInt(body.quantity, 10);
  const price = String(body.price || "").trim();
  const note = String(body.note || "").trim() || null;

  const valid =
    company !== "" && product !== "" && quality !== "" &&
    !Number.isNaN(thickness) && size !== "" &&
    Number.isInteger(quantity) && quantity > 0 && price !== "";

  return { valid, company, product, quality, thickness, size, quantity, price, note };
}

function logMovement(order, userName, type, fromStatus, toStatus) {
  stmtMovementInsert.run(
    order.id || null, userName, type, order.company, order.product,
    fromStatus || null, toStatus || null
  );
}

/* ---------- List (filters + archive rule) ---------- */

router.get("/api/orders", requireAuth, (req, res) => {
  const text = String(req.query.text || "").trim().toLowerCase();
  const status = String(req.query.status || "").trim();
  const from = String(req.query.from || "").trim();   /* YYYY-MM-DD */
  const to = String(req.query.to || "").trim();

  let rows = db.prepare(`SELECT ${ORDER_FIELDS} FROM orders ORDER BY id DESC`).all();

  if (text !== "") {
    rows = rows.filter((o) =>
      (o.company + " " + o.product).toLowerCase().includes(text)
    );
  }
  if (STATUS_FLOW.includes(status)) {
    rows = rows.filter((o) => o.status === status);
  }
  if (from !== "") rows = rows.filter((o) => o.created_at.slice(0, 10) >= from);
  if (to !== "") rows = rows.filter((o) => o.created_at.slice(0, 10) <= to);

  /* Archive rule: DELIVERED orders are excluded from the active result
     set unless the DELIVERED filter is explicitly selected. The archive
     itself is always returned separately. */
  const active =
    status === "DELIVERED" ? rows : rows.filter((o) => o.status !== "DELIVERED");
  const archive = db
    .prepare(`SELECT ${ORDER_FIELDS} FROM orders WHERE status = 'DELIVERED' ORDER BY updated_at DESC`)
    .all();

  res.json({ orders: active, archive });
});

/* ---------- Create / edit / delete ---------- */

router.post("/api/orders", requireAuth, (req, res, next) => {
  try {
    const p = parseOrderBody(req.body);
    if (!p.valid) return res.status(400).json({ error: "MISSING_FIELDS" });

    const create = db.transaction(() => {
      const info = stmtOrderInsert.run(
        p.company, p.product, p.quality, p.thickness, p.size,
        p.quantity, p.price, p.note, req.currentUser.name
      );
      const order = stmtOrderGet.get(info.lastInsertRowid);
      logMovement(order, req.currentUser.name, "CREATED", null, null);
      return order;
    });

    res.status(201).json({ order: create() });
  } catch (err) {
    next(err);
  }
});

router.put("/api/orders/:id", requireAuth, (req, res, next) => {
  try {
    const order = stmtOrderGet.get(parseInt(req.params.id, 10));
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });

    const p = parseOrderBody(req.body);
    if (!p.valid) return res.status(400).json({ error: "MISSING_FIELDS" });

    const update = db.transaction(() => {
      stmtOrderUpdate.run(
        p.company, p.product, p.quality, p.thickness, p.size,
        p.quantity, p.price, p.note, order.id
      );
      logMovement({ ...order, company: p.company, product: p.product },
        req.currentUser.name, "EDITED", null, null);
    });
    update();

    res.json({ order: stmtOrderGet.get(order.id) });
  } catch (err) {
    next(err);
  }
});

router.delete("/api/orders/:id", requireAuth, requireRole("ADMIN"), async (req, res, next) => {
  try {
    const order = stmtOrderGet.get(parseInt(req.params.id, 10));
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });

    /* Files are deleted only together with their record (owner's rule):
       collect the keys before CASCADE removes the rows. */
    const fileKeys = db.prepare("SELECT file_key FROM order_files WHERE order_id = ?")
      .all(order.id).map((r) => r.file_key);

    const remove = db.transaction(() => {
      logMovement(order, req.currentUser.name, "DELETED", null, null);
      stmtOrderDelete.run(order.id);
    });
    remove();

    for (const key of fileKeys) await storage.deleteFile(key);

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* ---------- Status flow (one step forward or back) ---------- */

router.put("/api/orders/:id/status", requireAuth, (req, res, next) => {
  try {
    const order = stmtOrderGet.get(parseInt(req.params.id, 10));
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });

    const toStatus = String(req.body.status || "");
    const fromIndex = STATUS_FLOW.indexOf(order.status);
    const toIndex = STATUS_FLOW.indexOf(toStatus);
    if (toIndex === -1 || Math.abs(toIndex - fromIndex) !== 1) {
      return res.status(400).json({ error: "INVALID_STATUS_STEP" });
    }

    const change = db.transaction(() => {
      stmtOrderStatus.run(toStatus, order.id);
      logMovement(order, req.currentUser.name, "STATUS", order.status, toStatus);
    });
    change();

    res.json({ order: stmtOrderGet.get(order.id) });
  } catch (err) {
    next(err);
  }
});

/* ---------- Stock deduction (manual, both roles) ---------- */

router.put("/api/orders/:id/deduction", requireAuth, (req, res, next) => {
  try {
    const order = stmtOrderGet.get(parseInt(req.params.id, 10));
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });

    /* Guard against double submits / replays: deduction is a one-shot
       decision per order. */
    if (order.deduction_status !== "PENDING") {
      return res.status(409).json({ error: "DEDUCTION_ALREADY_SET" });
    }

    /* "Düşüm gerekmiyor": mark and stop. */
    if (req.body.not_needed === true) {
      const mark = db.transaction(() => {
        stmtOrderDeduction.run("NOT_NEEDED", order.id);
        logMovement(order, req.currentUser.name, "NO_DEDUCTION", null, null);
      });
      mark();
      return res.json({ order: stmtOrderGet.get(order.id) });
    }

    const quality = String(req.body.quality || "").trim();
    const thickness = Number(String(req.body.thickness || "").replace(",", "."));
    const size = String(req.body.size || "").trim();
    const quantity = parseInt(req.body.quantity, 10);

    if (quality === "" || Number.isNaN(thickness) || size === "" ||
        !Number.isInteger(quantity) || quantity <= 0) {
      return res.status(400).json({ error: "MISSING_FIELDS" });
    }

    const deduct = db.transaction(() => {
      const stock = stmtStockFindByNames.get(quality, thickness, size);
      if (!stock) {
        throw Object.assign(new Error("stock"), { api: "STOCK_NOT_FOUND" });
      }
      if (stock.quantity < quantity) {
        throw Object.assign(new Error("insufficient"), { api: "INSUFFICIENT_STOCK" });
      }
      stmtStockDecrement.run(quantity, stock.id);
      stmtStockMovementInsert.run(req.currentUser.name, quality, thickness, quantity);
      stmtOrderDeduction.run("DONE", order.id);
      logMovement(order, req.currentUser.name, "DEDUCTED", null, null);
    });

    try {
      deduct();
    } catch (err) {
      if (err.api === "STOCK_NOT_FOUND") return res.status(404).json({ error: err.api });
      if (err.api === "INSUFFICIENT_STOCK") return res.status(409).json({ error: err.api });
      throw err;
    }

    res.json({ order: stmtOrderGet.get(order.id) });
  } catch (err) {
    next(err);
  }
});

/* ---------- Recent movements (15/page, latest 500) ---------- */

router.get("/api/orders/movements", requireAuth, (req, res) => {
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

/* ---------- Home page summary ---------- */

router.get("/api/summary", requireAuth, (req, res) => {
  const byStatus = {};
  ["NEW", "PREPARING", "READY"].forEach((status) => {
    byStatus[status] = db
      .prepare(
        "SELECT id, company, product, thickness, quantity FROM orders " +
        "WHERE status = ? ORDER BY id DESC"
      )
      .all(status);
  });

  const criticalStocks = db
    .prepare(
      "SELECT q.name AS quality, s.thickness, s.size, s.quantity FROM stocks s " +
      "JOIN qualities q ON q.id = s.quality_id " +
      "WHERE s.is_visible = 1 AND s.quantity < ? " +
      "ORDER BY q.name, s.thickness"
    )
    .all(require("./stoklar-rotalari").CRITICAL_STOCK_THRESHOLD);

  res.json({ orders: byStatus, critical_stocks: criticalStocks });
});

module.exports = { router };
