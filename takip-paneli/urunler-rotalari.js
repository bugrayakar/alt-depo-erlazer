/*
 * Is Paneli - v0.5
 * Products API.
 *
 * Products and stocks are fully independent tables: no relation, no
 * sync (spec §5.5).
 *
 * Permission matrix (spec):
 *   - list: both roles
 *   - increase / decrease quantity: both roles; the amount AND the
 *     reason are both mandatory
 *   - create / edit / delete: ADMIN
 *
 * Edit fields per spec: code, quantity, quality, price, heat, paint.
 * Movement rows store code+name snapshots; history survives deletions.
 * Photos are stored on local server storage (product_files table).
 */

"use strict";

const express = require("express");
const db = require("./veritabani");
const { requireAuth, requireRole } = require("./kimlik");
const storage = require("./depo");

const router = express.Router();
const adminOnly = [requireAuth, requireRole("ADMIN")];

const TRISTATE = ["YES", "NO", "PARTIAL"];
const MOVEMENTS_PER_PAGE = 15;
const MOVEMENTS_DISPLAY_LIMIT = 500;

/* ---------- Prepared statements ---------- */

const PRODUCT_FIELDS =
  "id, code, name, quantity, quality, price, heat, paint, created_at, " +
  "(SELECT COUNT(*) FROM product_files f WHERE f.product_id = products.id) AS photo_count";

const stmtList = db.prepare(`SELECT ${PRODUCT_FIELDS} FROM products ORDER BY code`);
const stmtGet = db.prepare(`SELECT ${PRODUCT_FIELDS} FROM products WHERE id = ?`);
const stmtInsert = db.prepare(
  "INSERT INTO products (code, name, quantity, quality, price, heat, paint) " +
  "VALUES (?, ?, ?, ?, ?, ?, ?)"
);
const stmtUpdate = db.prepare(
  "UPDATE products SET code = ?, quantity = ?, quality = ?, price = ?, heat = ?, " +
  "paint = ?, updated_at = datetime('now') WHERE id = ?"
);
const stmtQuantity = db.prepare(
  "UPDATE products SET quantity = quantity + ?, updated_at = datetime('now') WHERE id = ?"
);
const stmtDelete = db.prepare("DELETE FROM products WHERE id = ?");

const stmtMovementInsert = db.prepare(
  "INSERT INTO product_movements (user_name, type, code, name, quantity, reason) " +
  "VALUES (?, ?, ?, ?, ?, ?)"
);
const stmtMovementsRecent = db.prepare(
  "SELECT user_name, type, code, name, quantity, reason, created_at " +
  "FROM product_movements ORDER BY id DESC LIMIT ?"
);

function logMovement(userName, type, product, quantity, reason) {
  stmtMovementInsert.run(
    userName, type, product.code, product.name, quantity || null, reason || null
  );
}

/* ---------- List (filters are applied client-side; the dataset is an
   internal product catalogue and stays small) ---------- */

router.get("/api/products", requireAuth, (req, res) => {
  res.json({ products: stmtList.all() });
});

/* ---------- Create (ADMIN) ---------- */

router.post("/api/products", adminOnly, (req, res, next) => {
  try {
    const code = String(req.body.code || "").trim();
    const name = String(req.body.name || "").trim();
    const quantity = parseInt(req.body.quantity, 10);
    const quality = String(req.body.quality || "").trim();
    const price = String(req.body.price || "").trim();
    const heat = String(req.body.heat || "");
    const paint = String(req.body.paint || "");

    if (code === "" || name === "" || !Number.isInteger(quantity) || quantity < 0 ||
        quality === "" || price === "" || !TRISTATE.includes(heat) || !TRISTATE.includes(paint)) {
      return res.status(400).json({ error: "MISSING_FIELDS" });
    }

    const create = db.transaction(() => {
      const info = stmtInsert.run(code, name, quantity, quality, price, heat, paint);
      logMovement(req.currentUser.name, "CREATED", { code, name }, null, null);
      return info.lastInsertRowid;
    });

    res.status(201).json({ id: create() });
  } catch (err) {
    next(err);
  }
});

/* ---------- Edit (ADMIN; fields per spec) ---------- */

router.put("/api/products/:id", adminOnly, (req, res, next) => {
  try {
    const product = stmtGet.get(parseInt(req.params.id, 10));
    if (!product) return res.status(404).json({ error: "NOT_FOUND" });

    const code = String(req.body.code || "").trim();
    const quantity = parseInt(req.body.quantity, 10);
    const quality = String(req.body.quality || "").trim();
    const price = String(req.body.price || "").trim();
    const heat = String(req.body.heat || "");
    const paint = String(req.body.paint || "");

    if (code === "" || !Number.isInteger(quantity) || quantity < 0 || quality === "" ||
        price === "" || !TRISTATE.includes(heat) || !TRISTATE.includes(paint)) {
      return res.status(400).json({ error: "MISSING_FIELDS" });
    }

    const update = db.transaction(() => {
      stmtUpdate.run(code, quantity, quality, price, heat, paint, product.id);
      logMovement(req.currentUser.name, "EDITED", { code, name: product.name }, null, null);
    });
    update();

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* ---------- Quantity change (both roles; amount + reason mandatory) ---------- */

router.put("/api/products/:id/quantity", requireAuth, (req, res, next) => {
  try {
    const product = stmtGet.get(parseInt(req.params.id, 10));
    if (!product) return res.status(404).json({ error: "NOT_FOUND" });

    const direction = String(req.body.direction || "");
    const quantity = parseInt(req.body.quantity, 10);
    const reason = String(req.body.reason || "").trim();

    if (!["INCREASE", "DECREASE"].includes(direction) ||
        !Number.isInteger(quantity) || quantity <= 0 || reason === "") {
      return res.status(400).json({ error: "MISSING_FIELDS" });
    }

    if (direction === "DECREASE" && product.quantity < quantity) {
      return res.status(409).json({ error: "INSUFFICIENT_QUANTITY" });
    }

    const apply = db.transaction(() => {
      stmtQuantity.run(direction === "INCREASE" ? quantity : -quantity, product.id);
      logMovement(
        req.currentUser.name,
        direction === "INCREASE" ? "INCREASED" : "DECREASED",
        product, quantity, reason
      );
    });
    apply();

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* ---------- Delete (ADMIN, confirmed in the UI) ---------- */

router.delete("/api/products/:id", adminOnly, async (req, res, next) => {
  try {
    const product = stmtGet.get(parseInt(req.params.id, 10));
    if (!product) return res.status(404).json({ error: "NOT_FOUND" });

    /* Files are deleted only together with their record (owner's rule). */
    const fileKeys = db.prepare("SELECT file_key FROM product_files WHERE product_id = ?")
      .all(product.id).map((r) => r.file_key);

    const remove = db.transaction(() => {
      logMovement(req.currentUser.name, "DELETED", product, null, null);
      stmtDelete.run(product.id);
    });
    remove();

    for (const key of fileKeys) await storage.deleteFile(key);

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* ---------- Recent movements (15/page, latest 500) ---------- */

router.get("/api/products/movements", requireAuth, (req, res) => {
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

module.exports = { router };
