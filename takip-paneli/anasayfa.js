/*
 * Is Paneli - v0.5
 * Home page - wired to GET /api/summary, with a sample data fallback
 * for static review.
 *
 * Four areas, no pagination: NEW (top-left), READY (top-right),
 * PREPARING (bottom-left), critical stock (bottom-right). Rows are
 * column-aligned without headers:
 *   order areas:    company | product | thickness | quantity
 *   critical stock: quality | thickness | quantity
 */

"use strict";

function appendCells(li, values) {
  values.forEach((value) => {
    const span = document.createElement("span");
    span.textContent = String(value);
    li.appendChild(span);
  });
}

function renderOrderPanel(panelEl, status, orders) {
  panelEl.querySelector(".panel-count").textContent = String(orders.length);
  panelEl.querySelector(".panel-all").setAttribute("href", "siparisler.html?status=" + status);

  const listEl = panelEl.querySelector(".panel-list");
  listEl.classList.add("cols-order");
  listEl.innerHTML = "";

  orders.forEach((order) => {
    const li = document.createElement("li");
    appendCells(li, [order.company, order.product, order.thickness, order.quantity]);
    listEl.appendChild(li);
  });
}

function renderCriticalStockPanel(panelEl, stocks) {
  panelEl.querySelector(".panel-count").textContent = String(stocks.length);

  const listEl = panelEl.querySelector(".panel-list");
  listEl.classList.add("cols-stock");
  listEl.innerHTML = "";

  stocks.forEach((stock) => {
    const li = document.createElement("li");

    const qualitySpan = document.createElement("span");
    qualitySpan.textContent = stock.quality;
    const thicknessSpan = document.createElement("span");
    thicknessSpan.textContent = String(stock.thickness);
    const qtySpan = document.createElement("span");
    qtySpan.className = "critical-count";
    qtySpan.textContent = String(stock.quantity);

    li.append(qualitySpan, thicknessSpan, qtySpan);
    listEl.appendChild(li);
  });
}

/* Static review fallback: derive the same shape from the sample data. */
function sampleSummary() {
  const byStatus = { NEW: [], PREPARING: [], READY: [] };
  if (typeof SAMPLE_ORDERS !== "undefined") {
    SAMPLE_ORDERS.forEach((o) => {
      if (byStatus[o.status]) byStatus[o.status].push(o);
    });
  }
  const threshold =
    typeof CRITICAL_STOCK_THRESHOLD !== "undefined" ? CRITICAL_STOCK_THRESHOLD : 1;
  const critical =
    typeof SAMPLE_STOCKS !== "undefined"
      ? SAMPLE_STOCKS.filter((s) => s.visible && s.quantity < threshold)
      : [];
  return { orders: byStatus, critical_stocks: critical };
}

async function initHome() {
  const { ok, body } = await apiRequest("/api/summary");
  const summary = ok ? body : sampleSummary();

  renderOrderPanel(document.getElementById("panel-new"), "NEW", summary.orders.NEW || []);
  renderOrderPanel(document.getElementById("panel-ready"), "READY", summary.orders.READY || []);
  renderOrderPanel(document.getElementById("panel-preparing"), "PREPARING", summary.orders.PREPARING || []);
  renderCriticalStockPanel(document.getElementById("panel-critical"), summary.critical_stocks || []);
}

document.addEventListener("DOMContentLoaded", initHome);
