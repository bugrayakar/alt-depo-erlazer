/*
 * Is Paneli - v0.5
 * Word (.docx) outputs - ADMIN only (spec §6).
 *
 * All four outputs are real tables (aligned columns, bold headers):
 *   - Stocks:          Kalite, Kalınlık, Ölçü/Ebat, Adet        (no date range; current stock)
 *   - Orders (active): Firma, Ürün, Kalite, Kalınlık, Adet,
 *                      Fiyat, Durum                              (date range asked; screen filters respected)
 *   - Orders (archive): Firma, Ürün, Kalite, Kalınlık, Adet,
 *                      Fiyat, Son hareket tarihi ve saati        (date range asked; "Arşiv" heading,
 *                                                                 no status column by design)
 *   - Products:        Kod, Ad, Adet, Kalite, Fiyat              (no date range)
 *
 * Column labels are visible Turkish text, so they resolve from the
 * server-side copy of the label dictionary (single source per layer);
 * they are not hard-coded per table.
 *
 * docx-js notes applied: columnWidths on the table AND width on every
 * cell, both DXA; no literal newlines; Montserrat as the requested
 * font (viewers fall back if it is not installed).
 */

"use strict";

const express = require("express");
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType,
} = require("docx");
const db = require("./veritabani");
const { requireAuth, requireRole } = require("./kimlik");

const router = express.Router();
const adminOnly = [requireAuth, requireRole("ADMIN")];

const FONT = "Montserrat";
const TABLE_WIDTH_DXA = 9600; /* fits A4 portrait with default margins */

/* Turkish labels used inside the documents (server-side dictionary). */
const LABELS = {
  archive: "Arşiv",
  status: {
    NEW: "Yeni",
    PREPARING: "Hazırlanıyor",
    READY: "Hazır",
    DELIVERED: "Teslim edildi",
  },
  columns: {
    quality: "Kalite",
    thickness: "Kalınlık",
    size: "Ölçü/Ebat",
    quantity: "Adet",
    company: "Firma",
    product: "Ürün",
    price: "Fiyat",
    statusCol: "Durum",
    lastMovement: "Son hareket tarihi ve saati",
    code: "Kod",
    name: "Ad",
  },
};

/* ---------- docx helpers ---------- */

function cell(text, { bold = false, width }) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    children: [
      new Paragraph({
        children: [new TextRun({ text: String(text ?? ""), bold, font: FONT, size: 22 })],
      }),
    ],
  });
}

function buildTable(headers, rows, columnWidths) {
  return new Table({
    columnWidths,
    width: { size: TABLE_WIDTH_DXA, type: WidthType.DXA },
    rows: [
      new TableRow({
        children: headers.map((h, i) => cell(h, { bold: true, width: columnWidths[i] })),
      }),
      ...rows.map(
        (r) => new TableRow({
          children: r.map((v, i) => cell(v, { width: columnWidths[i] })),
        })
      ),
    ],
  });
}

async function sendDoc(res, filename, children) {
  const doc = new Document({
    styles: {
      default: { document: { run: { font: FONT, size: 22 } } },
    },
    sections: [{ children }],
  });
  const buffer = await Packer.toBuffer(doc);
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  );
  res.setHeader("Content-Disposition", 'attachment; filename="' + filename + '"');
  res.send(buffer);
}

/* UTC "YYYY-MM-DD HH:MM:SS" -> local "dd.mm.yyyy hh:mm" (TZ env). */
function formatLocal(utcText) {
  if (!utcText) return "";
  const d = new Date(String(utcText).replace(" ", "T") + "Z");
  if (isNaN(d.getTime())) return String(utcText);
  const pad = (n) => String(n).padStart(2, "0");
  return (
    pad(d.getDate()) + "." + pad(d.getMonth() + 1) + "." + d.getFullYear() +
    " " + pad(d.getHours()) + ":" + pad(d.getMinutes())
  );
}

/* ---------- Stocks: current snapshot, no date range ---------- */

router.get("/api/print/stocks", adminOnly, async (req, res, next) => {
  try {
    /* Hidden records are hidden from lists, so the printout carries the
       visible stock only. */
    const rows = db.prepare(
      "SELECT q.name AS quality, s.thickness, s.size, s.quantity " +
      "FROM stocks s JOIN qualities q ON q.id = s.quality_id " +
      "WHERE s.is_visible = 1 ORDER BY q.name, s.thickness, s.size"
    ).all();

    const c = LABELS.columns;
    const table = buildTable(
      [c.quality, c.thickness, c.size, c.quantity],
      rows.map((r) => [r.quality, r.thickness, r.size, r.quantity]),
      [2800, 2000, 2800, 2000]
    );
    await sendDoc(res, "stoklar.docx", [table]);
  } catch (err) {
    next(err);
  }
});

/* ---------- Orders (active): screen filters + asked date range ---------- */

router.get("/api/print/orders", adminOnly, async (req, res, next) => {
  try {
    const text = String(req.query.text || "").trim().toLowerCase();
    const status = String(req.query.status || "").trim();
    const from = String(req.query.from || "").trim();
    const to = String(req.query.to || "").trim();

    const where = [];
    const params = [];
    if (text !== "") {
      where.push("(LOWER(company) LIKE ? OR LOWER(product) LIKE ?)");
      params.push("%" + text + "%", "%" + text + "%");
    }
    if (Object.prototype.hasOwnProperty.call(LABELS.status, status)) {
      where.push("status = ?");
      params.push(status);
    } else {
      where.push("status != 'DELIVERED'");
    }
    if (from !== "") { where.push("date(created_at) >= ?"); params.push(from); }
    if (to !== "")   { where.push("date(created_at) <= ?"); params.push(to); }

    const rows = db.prepare(
      "SELECT company, product, quality, thickness, quantity, price, status " +
      "FROM orders WHERE " + where.join(" AND ") + " ORDER BY id DESC"
    ).all(...params);

    const c = LABELS.columns;
    const table = buildTable(
      [c.company, c.product, c.quality, c.thickness, c.quantity, c.price, c.statusCol],
      rows.map((r) => [
        r.company, r.product, r.quality, r.thickness, r.quantity, r.price,
        LABELS.status[r.status] || r.status,
      ]),
      [1700, 1700, 1200, 1100, 900, 1300, 1700]
    );
    await sendDoc(res, "siparisler.docx", [table]);
  } catch (err) {
    next(err);
  }
});

/* ---------- Orders (archive): "Arşiv" heading, last movement column ---------- */

router.get("/api/print/orders-archive", adminOnly, async (req, res, next) => {
  try {
    const from = String(req.query.from || "").trim();
    const to = String(req.query.to || "").trim();

    /* The asked range applies to the archive's own timeline: the last
       movement (updated_at) of each delivered order. */
    const where = ["o.status = 'DELIVERED'"];
    const params = [];
    if (from !== "") { where.push("date(o.updated_at) >= ?"); params.push(from); }
    if (to !== "")   { where.push("date(o.updated_at) <= ?"); params.push(to); }

    const rows = db.prepare(
      "SELECT o.company, o.product, o.quality, o.thickness, o.quantity, o.price, " +
      "COALESCE(MAX(m.created_at), o.updated_at) AS last_movement " +
      "FROM orders o LEFT JOIN order_movements m ON m.order_id = o.id " +
      "WHERE " + where.join(" AND ") + " GROUP BY o.id ORDER BY o.id DESC"
    ).all(...params);

    const c = LABELS.columns;
    const heading = new Paragraph({
      children: [new TextRun({ text: LABELS.archive, bold: true, font: FONT, size: 22 })],
      spacing: { after: 200 },
    });
    const table = buildTable(
      [c.company, c.product, c.quality, c.thickness, c.quantity, c.price, c.lastMovement],
      rows.map((r) => [
        r.company, r.product, r.quality, r.thickness, r.quantity, r.price,
        formatLocal(r.last_movement),
      ]),
      [1600, 1600, 1100, 1000, 800, 1200, 2300]
    );
    await sendDoc(res, "arsiv.docx", [heading, table]);
  } catch (err) {
    next(err);
  }
});

/* ---------- Products: no date range ---------- */

router.get("/api/print/products", adminOnly, async (req, res, next) => {
  try {
    const rows = db.prepare(
      "SELECT code, name, quantity, quality, price FROM products ORDER BY code"
    ).all();

    const c = LABELS.columns;
    const table = buildTable(
      [c.code, c.name, c.quantity, c.quality, c.price],
      rows.map((r) => [r.code, r.name, r.quantity, r.quality, r.price]),
      [1800, 3000, 1200, 1800, 1800]
    );
    await sendDoc(res, "urunler.docx", [table]);
  } catch (err) {
    next(err);
  }
});

module.exports = { router };
