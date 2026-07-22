/*
 * Is Paneli - v0.5
 * File upload/download routes (local server storage, multi-file model).
 *
 * Rules (owner's revision):
 * - Uploads are never deleted or replaced by later uploads. Every upload
 *   is an independent file; same-name files are told apart by their
 *   upload timestamp (shown next to the name, and stamped into the
 *   download filename).
 * - No version logic: two same-name files are simply two files.
 * - Files are deleted only together with their parent record.
 *
 * Permissions: order attachments follow order editing (both roles);
 * product photos follow product editing (ADMIN).
 * Types: orders accept .dxf/.pdf; products accept images.
 */

"use strict";

const express = require("express");
const multer = require("multer");
const db = require("./veritabani");
const config = require("./ayarlar");
const storage = require("./depo");
const { requireAuth, requireRole } = require("./kimlik");

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1 },
});

const ORDER_FILE_TYPES = {
  ".dxf": "application/dxf",
  ".pdf": "application/pdf",
};
const IMAGE_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

const stmtOrderExists = db.prepare("SELECT id FROM orders WHERE id = ?");
const stmtProductExists = db.prepare("SELECT id FROM products WHERE id = ?");

const stmtOrderFileInsert = db.prepare(
  "INSERT INTO order_files (order_id, file_key, file_name) VALUES (?, ?, ?)"
);
const stmtOrderFilesList = db.prepare(
  "SELECT id, file_name, created_at FROM order_files WHERE order_id = ? ORDER BY id DESC"
);
const stmtOrderFileGet = db.prepare("SELECT * FROM order_files WHERE id = ?");

const stmtProductFileInsert = db.prepare(
  "INSERT INTO product_files (product_id, file_key, file_name) VALUES (?, ?, ?)"
);
const stmtProductLatestPhoto = db.prepare(
  "SELECT * FROM product_files WHERE product_id = ? ORDER BY id DESC LIMIT 1"
);

function extensionOf(name) {
  const i = String(name).lastIndexOf(".");
  return i === -1 ? "" : String(name).slice(i).toLowerCase();
}

/* "parca.dxf" + 2026-01-01 14:30 -> "parca-01.01.2026-14.30.dxf"
   (owner's rule: the upload date rides in the filename). */
function stampedName(fileName, utcCreatedAt) {
  const d = new Date(String(utcCreatedAt).replace(" ", "T") + "Z");
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = isNaN(d.getTime())
    ? ""
    : "-" + pad(d.getDate()) + "." + pad(d.getMonth() + 1) + "." + d.getFullYear() +
      "-" + pad(d.getHours()) + "." + pad(d.getMinutes());
  const ext = extensionOf(fileName);
  const base = ext ? fileName.slice(0, -ext.length) : fileName;
  return base + stamp + ext;
}

/* multer errors (e.g. size limit) -> clean JSON */
function uploadSingle(field) {
  const handler = upload.single(field);
  return (req, res, next) => {
    handler(req, res, (err) => {
      if (err) {
        const code = err.code === "LIMIT_FILE_SIZE" ? "FILE_TOO_LARGE" : "UPLOAD_FAILED";
        return res.status(400).json({ error: code });
      }
      next();
    });
  };
}

/* ---------- Order attachments (both roles) ---------- */

/* Append-only: a new upload never touches earlier files. */
router.post(
  "/api/orders/:id/file",
  requireAuth, uploadSingle("file"),
  async (req, res, next) => {
    try {
      const order = stmtOrderExists.get(parseInt(req.params.id, 10));
      if (!order) return res.status(404).json({ error: "NOT_FOUND" });
      if (!req.file) return res.status(400).json({ error: "MISSING_FIELDS" });

      const ext = extensionOf(req.file.originalname);
      if (!ORDER_FILE_TYPES[ext]) {
        return res.status(400).json({ error: "INVALID_FILE_TYPE" });
      }

      const key = storage.buildKey("orders", order.id, req.file.originalname);
      await storage.putFile(key, req.file.buffer);
      const info = stmtOrderFileInsert.run(order.id, key, req.file.originalname);

      res.json({ ok: true, id: info.lastInsertRowid });
    } catch (err) {
      next(err);
    }
  }
);

/* Dated list for the "Dosyalar (N)" window. */
router.get("/api/orders/:id/files", requireAuth, (req, res) => {
  const order = stmtOrderExists.get(parseInt(req.params.id, 10));
  if (!order) return res.status(404).json({ error: "NOT_FOUND" });
  res.json({ files: stmtOrderFilesList.all(order.id) });
});

router.get("/api/files/order-file/:fileId", requireAuth, (req, res, next) => {
  try {
    const file = stmtOrderFileGet.get(parseInt(req.params.fileId, 10));
    if (!file) return res.status(404).json({ error: "NOT_FOUND" });

    const obj = storage.getFile(file.file_key);
    const ext = extensionOf(file.file_name);
    res.setHeader("Content-Type", ORDER_FILE_TYPES[ext] || "application/octet-stream");
    res.setHeader("Content-Length", obj.contentLength);
    res.setHeader(
      "Content-Disposition",
      "attachment; filename*=UTF-8''" +
        encodeURIComponent(stampedName(file.file_name, file.created_at))
    );
    obj.stream.pipe(res);
  } catch (err) {
    next(err);
  }
});

/* ---------- Product photos (ADMIN upload) ---------- */

/* Append-only as well: earlier photos stay on disk and in the table;
   the product list shows the most recent one. */
router.post(
  "/api/products/:id/photo",
  requireAuth, requireRole("ADMIN"), uploadSingle("photo"),
  async (req, res, next) => {
    try {
      const product = stmtProductExists.get(parseInt(req.params.id, 10));
      if (!product) return res.status(404).json({ error: "NOT_FOUND" });
      if (!req.file) return res.status(400).json({ error: "MISSING_FIELDS" });

      const ext = extensionOf(req.file.originalname);
      if (!IMAGE_TYPES[ext]) {
        return res.status(400).json({ error: "INVALID_FILE_TYPE" });
      }

      const key = storage.buildKey("products", product.id, req.file.originalname);
      await storage.putFile(key, req.file.buffer);
      stmtProductFileInsert.run(product.id, key, req.file.originalname);

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

/* Serves the most recent photo of the product. */
router.get("/api/files/product/:id", requireAuth, (req, res, next) => {
  try {
    const file = stmtProductLatestPhoto.get(parseInt(req.params.id, 10));
    if (!file) return res.status(404).json({ error: "NOT_FOUND" });

    const obj = storage.getFile(file.file_key);
    const ext = extensionOf(file.file_name);
    res.setHeader("Content-Type", IMAGE_TYPES[ext] || "application/octet-stream");
    res.setHeader("Content-Length", obj.contentLength);
    obj.stream.pipe(res);
  } catch (err) {
    next(err);
  }
});

module.exports = { router };
