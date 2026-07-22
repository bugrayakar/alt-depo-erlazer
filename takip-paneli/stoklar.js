/*
 * Is Paneli - v0.5
 * Stocks page - wired to the real API, with an in-memory fallback to
 * the sample data when the backend is not running (static
 * review mode).
 *
 * Spec highlights honored here:
 * - Filters (quality, thickness) are selects only, no manual entry.
 * - Sorting: quality, then thickness, then size ascending.
 * - Status: red "Kritik stok" when quantity < threshold (server
 *   constant; default 1).
 * - Actions (show/hide, edit, delete) are ADMIN only; edit locks the
 *   quality field visibly.
 * - Recent movements: 15 per page, most recent 500 only; older rows
 *   stay in the database.
 */

"use strict";

const stockState = {
  role: null,
  offline: false,
  criticalThreshold: 1, /* replaced by the server value when online */
  stocks: [],
  qualities: [], /* [{ id, name }] */
  movements: [],
  movementsPage: 1,
  movementsTotalPages: 1,
  filterQuality: "",
  filterThickness: "",
  addRemoveMode: "ADD",
  editingId: null,
  deletingId: null,
};

/* ---------- Sorting (quality -> thickness -> size ascending) ---------- */

function sizeParts(size) {
  return String(size).split("x").map((p) => parseFloat(String(p).replace(",", "."))) ;
}

function compareStocks(a, b) {
  const q = String(a.quality).localeCompare(String(b.quality), "tr");
  if (q !== 0) return q;
  if (a.thickness !== b.thickness) return a.thickness - b.thickness;
  const [aw = 0, ah = 0] = sizeParts(a.size);
  const [bw = 0, bh = 0] = sizeParts(b.size);
  if (aw !== bw) return aw - bw;
  return ah - bh;
}

/* ---------- Loaders (API first, sample fallback) ---------- */

async function loadQualities() {
  const { ok, status, body } = await apiRequest("/api/qualities");
  if (ok) {
    stockState.qualities = body.qualities;
    return;
  }
  if (status === 0 && typeof SAMPLE_QUALITIES !== "undefined") {
    stockState.offline = true;
    stockState.qualities = SAMPLE_QUALITIES.map((name, i) => ({ id: i + 1, name }));
  }
}

function loadSampleStocks() {
  if (typeof SAMPLE_STOCKS === "undefined") return;
  stockState.criticalThreshold =
    typeof CRITICAL_STOCK_THRESHOLD !== "undefined" ? CRITICAL_STOCK_THRESHOLD : 1;
  stockState.stocks = SAMPLE_STOCKS.map((s) => ({
    id: s.id,
    qualityId: null,
    quality: s.quality,
    thickness: s.thickness,
    size: s.size,
    quantity: s.quantity,
    visible: s.visible,
  }));
}

async function loadStocks() {
  if (stockState.offline) {
    /* Offline was detected earlier (e.g. by loadQualities): make sure
       the sample rows are loaded exactly once. */
    if (stockState.stocks.length === 0) loadSampleStocks();
    return;
  }
  const { ok, status, body } = await apiRequest("/api/stocks");
  if (ok) {
    stockState.criticalThreshold = body.critical_threshold;
    stockState.stocks = body.stocks.map((s) => ({
      id: s.id,
      qualityId: s.quality_id,
      quality: s.quality,
      thickness: s.thickness,
      size: s.size,
      quantity: s.quantity,
      visible: s.is_visible === 1,
    }));
    return;
  }
  if (status === 0) {
    stockState.offline = true;
    loadSampleStocks();
  }
}

async function loadMovements(page) {
  if (stockState.offline) {
    renderMovements();
    return;
  }
  const { ok, body } = await apiRequest("/api/stocks/movements?page=" + (page || 1));
  if (ok) {
    stockState.movements = body.movements.map((m) => ({
      date: formatDbDate(m.created_at),
      user: m.user_name,
      type: m.type,
      quality: m.quality,
      thickness: m.thickness,
      quantity: m.quantity,
    }));
    stockState.movementsPage = body.page;
    stockState.movementsTotalPages = body.total_pages;
  }
  renderMovements();
}

/* ---------- Filters (selects, no manual entry) ---------- */

function refreshFilters() {
  const qualitySelect = document.getElementById("filter-quality");
  const thicknessSelect = document.getElementById("filter-thickness");

  const qualities = [...new Set(stockState.stocks.map((s) => s.quality))]
    .sort((a, b) => a.localeCompare(b, "tr"));
  const thicknesses = [...new Set(stockState.stocks.map((s) => s.thickness))]
    .sort((a, b) => a - b);

  fillSelect(qualitySelect, qualities, true);
  fillSelect(thicknessSelect, thicknesses, true);
  qualitySelect.value = stockState.filterQuality;
  thicknessSelect.value = stockState.filterThickness;
}

/* ---------- Section 1: current stocks ---------- */

function renderStocksTable() {
  const tbody = document.getElementById("stocks-tbody");
  tbody.innerHTML = "";

  stockState.stocks
    .filter((s) => stockState.filterQuality === "" || s.quality === stockState.filterQuality)
    .filter((s) => stockState.filterThickness === "" || String(s.thickness) === stockState.filterThickness)
    .sort(compareStocks)
    .forEach((stock) => {
      const tr = document.createElement("tr");
      if (!stock.visible) tr.className = "row-hidden";

      [stock.quality, stock.thickness, stock.size, stock.quantity].forEach((value) => {
        const td = document.createElement("td");
        td.textContent = String(value);
        tr.appendChild(td);
      });

      /* Status: critical when quantity is below the threshold */
      const statusTd = document.createElement("td");
      if (stock.quantity < stockState.criticalThreshold) {
        statusTd.textContent = t("stocks.critical");
        statusTd.className = "status-critical";
      }
      tr.appendChild(statusTd);

      /* Actions (admin only): show/hide, edit, delete */
      const actionsTd = document.createElement("td");
      const wrap = document.createElement("div");
      wrap.className = "cell-actions";

      if (stockState.role === "ADMIN") {
        const toggleBtn = document.createElement("button");
        toggleBtn.type = "button";
        toggleBtn.textContent = t(stock.visible ? "stocks.state_visible" : "stocks.state_hidden");
        toggleBtn.addEventListener("click", () => toggleVisibility(stock));

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.textContent = t("common.edit");
        editBtn.addEventListener("click", () => openEditModal(stock.id));

        const deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.textContent = t("common.delete");
        deleteBtn.addEventListener("click", () => openDeleteModal(stock.id));

        wrap.append(toggleBtn, editBtn, deleteBtn);
      }
      actionsTd.appendChild(wrap);
      tr.appendChild(actionsTd);

      tbody.appendChild(tr);
    });
}

async function toggleVisibility(stock) {
  if (stockState.offline) {
    stock.visible = !stock.visible;
    renderStocksTable();
    return;
  }
  await apiRequest("/api/stocks/" + stock.id + "/visibility", {
    method: "PUT",
    body: JSON.stringify({ is_visible: !stock.visible }),
  });
  await loadStocks();
  renderStocksTable();
}

/* ---------- Add/remove window (both roles) ---------- */

function setAddRemoveMode(mode) {
  stockState.addRemoveMode = mode;
  document.getElementById("mode-add").classList.toggle("selected", mode === "ADD");
  document.getElementById("mode-remove").classList.toggle("selected", mode === "REMOVE");
}

function showModalError(id, key) {
  const el = document.getElementById(id);
  if (!key) {
    el.classList.remove("visible");
    el.textContent = "";
    return;
  }
  el.textContent = t(key);
  el.classList.add("visible");
}

function openAddRemoveModal() {
  const qualitySelect = document.getElementById("ar-quality");
  qualitySelect.innerHTML = "";
  stockState.qualities.forEach((q) => {
    const opt = document.createElement("option");
    opt.value = String(q.id);
    opt.textContent = q.name;
    qualitySelect.appendChild(opt);
  });

  ["ar-thickness", "ar-size", "ar-quantity"].forEach((id) => {
    document.getElementById(id).value = "";
  });
  setAddRemoveMode("ADD"); /* window always opens with ADD selected */
  showModalError("ar-error", null);
  openModal("modal-add-remove");
}

const STOCK_ERROR_KEYS = {
  STOCK_NOT_FOUND: "stocks.error_not_found",
  INSUFFICIENT_STOCK: "stocks.error_insufficient",
  STOCK_EXISTS: "stocks.error_duplicate",
  QUALITY_EXISTS: "stocks.error_quality_exists",
};

async function applyAddRemove() {
  const qualityId = parseInt(document.getElementById("ar-quality").value, 10);
  const thicknessText = document.getElementById("ar-thickness").value.trim();
  const size = document.getElementById("ar-size").value.trim();
  const quantity = parseInt(document.getElementById("ar-quantity").value, 10);
  const thickness = parseFloat(thicknessText.replace(",", "."));

  if (!qualityId || thicknessText === "" || isNaN(thickness) || size === "" ||
      isNaN(quantity) || quantity <= 0) {
    return;
  }

  if (stockState.offline) {
    applyAddRemoveOffline(qualityId, thickness, size, quantity);
    return;
  }

  const { ok, body } = await apiRequest("/api/stocks/movement", {
    method: "POST",
    body: JSON.stringify({
      quality_id: qualityId,
      thickness: thicknessText,
      size,
      quantity,
      type: stockState.addRemoveMode,
    }),
  });

  if (!ok) {
    showModalError("ar-error", STOCK_ERROR_KEYS[body.error] || "common.error_generic");
    return;
  }

  closeModal("modal-add-remove");
  await loadStocks();
  refreshFilters();
  renderStocksTable();
  loadMovements(1);
}

/* Static review mode: mutate the in-memory sample data. */
function applyAddRemoveOffline(qualityId, thickness, size, quantity) {
  const quality = stockState.qualities.find((q) => q.id === qualityId);
  const existing = stockState.stocks.find(
    (s) => s.quality === quality.name && s.thickness === thickness && s.size === size
  );

  if (stockState.addRemoveMode === "ADD") {
    if (existing) {
      existing.quantity += quantity;
    } else {
      stockState.stocks.push({
        id: Math.max(0, ...stockState.stocks.map((s) => s.id)) + 1,
        qualityId: null,
        quality: quality.name,
        thickness,
        size,
        quantity,
        visible: true,
      });
    }
  } else {
    if (!existing) {
      showModalError("ar-error", "stocks.error_not_found");
      return;
    }
    if (existing.quantity < quantity) {
      showModalError("ar-error", "stocks.error_insufficient");
      return;
    }
    existing.quantity -= quantity;
  }

  stockState.movements.unshift({
    date: nowStamp(),
    user: typeof CURRENT_USER !== "undefined" ? CURRENT_USER.name : "",
    type: stockState.addRemoveMode,
    quality: quality.name,
    thickness,
    quantity,
  });
  stockState.movementsPage = 1;

  closeModal("modal-add-remove");
  refreshFilters();
  renderStocksTable();
  renderMovements();
}

/* ---------- Add quality window (ADMIN) ---------- */

function renderQualityList() {
  const listEl = document.getElementById("quality-list");
  listEl.innerHTML = "";
  stockState.qualities
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, "tr"))
    .forEach((q) => {
      const li = document.createElement("li");
      li.textContent = q.name;
      listEl.appendChild(li);
    });
}

function openQualityModal() {
  document.getElementById("quality-name").value = "";
  showModalError("quality-error", null);
  renderQualityList();
  openModal("modal-add-quality");
}

async function applyQuality() {
  const name = document.getElementById("quality-name").value.trim();
  if (name === "") return;

  if (stockState.offline) {
    if (stockState.qualities.some((q) => q.name === name)) {
      showModalError("quality-error", "stocks.error_quality_exists");
      return;
    }
    stockState.qualities.push({
      id: Math.max(0, ...stockState.qualities.map((q) => q.id)) + 1,
      name,
    });
    document.getElementById("quality-name").value = "";
    renderQualityList();
    return;
  }

  const { ok, body } = await apiRequest("/api/qualities", {
    method: "POST",
    body: JSON.stringify({ name }),
  });

  if (!ok) {
    showModalError("quality-error", STOCK_ERROR_KEYS[body.error] || "common.error_generic");
    return;
  }

  showModalError("quality-error", null);
  document.getElementById("quality-name").value = "";
  await loadQualities();
  renderQualityList();
}

/* ---------- Edit window (ADMIN; quality locked) ---------- */

function openEditModal(id) {
  const stock = stockState.stocks.find((s) => s.id === id);
  if (!stock) return;
  stockState.editingId = id;

  const qualitySelect = document.getElementById("edit-quality");
  qualitySelect.innerHTML = "";
  const opt = document.createElement("option");
  opt.value = stock.quality;
  opt.textContent = stock.quality;
  qualitySelect.appendChild(opt);
  qualitySelect.value = stock.quality; /* disabled in HTML: visibly locked */

  document.getElementById("edit-thickness").value = stock.thickness;
  document.getElementById("edit-size").value = stock.size;
  showModalError("edit-error", null);

  openModal("modal-edit");
}

async function applyEdit() {
  const stock = stockState.stocks.find((s) => s.id === stockState.editingId);
  if (!stock) return;

  const thicknessText = document.getElementById("edit-thickness").value.trim();
  const size = document.getElementById("edit-size").value.trim();
  const thickness = parseFloat(thicknessText.replace(",", "."));
  if (thicknessText === "" || isNaN(thickness) || size === "") return;

  if (stockState.offline) {
    stock.thickness = thickness;
    stock.size = size;
    stockState.editingId = null;
    closeModal("modal-edit");
    refreshFilters();
    renderStocksTable();
    return;
  }

  const { ok, body } = await apiRequest("/api/stocks/" + stock.id, {
    method: "PUT",
    body: JSON.stringify({ thickness: thicknessText, size }),
  });

  if (!ok) {
    showModalError("edit-error", STOCK_ERROR_KEYS[body.error] || "common.error_generic");
    return;
  }

  stockState.editingId = null;
  closeModal("modal-edit");
  await loadStocks();
  refreshFilters();
  renderStocksTable();
}

/* ---------- Delete (ADMIN, confirmed) ---------- */

function openDeleteModal(id) {
  stockState.deletingId = id;
  openModal("modal-confirm-delete");
}

async function applyDelete() {
  if (stockState.deletingId) {
    if (stockState.offline) {
      stockState.stocks = stockState.stocks.filter((s) => s.id !== stockState.deletingId);
    } else {
      await apiRequest("/api/stocks/" + stockState.deletingId, { method: "DELETE" });
      await loadStocks();
    }
  }
  stockState.deletingId = null;
  closeModal("modal-confirm-delete");
  refreshFilters();
  renderStocksTable();
}

/* ---------- Section 2: recent movements ---------- */

function movementText(m) {
  const key = m.type === "ADD" ? "stocks.movement_added" : "stocks.movement_removed";
  return tf(key, { quality: m.quality, thickness: m.thickness, quantity: m.quantity });
}

function renderMovements() {
  let rows;
  let page;
  let totalPages;

  if (stockState.offline) {
    const limit = stockState.movements.slice(0, 500);
    totalPages = Math.max(1, Math.ceil(limit.length / 15));
    page = Math.min(stockState.movementsPage, totalPages);
    stockState.movementsPage = page;
    rows = limit.slice((page - 1) * 15, (page - 1) * 15 + 15);
  } else {
    rows = stockState.movements;
    page = stockState.movementsPage;
    totalPages = stockState.movementsTotalPages;
  }

  const tbody = document.getElementById("movements-tbody");
  tbody.innerHTML = "";
  rows.forEach((m) => {
    const tr = document.createElement("tr");
    [m.date, m.user, movementText(m)].forEach((value) => {
      const td = document.createElement("td");
      td.textContent = value;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });

  document.getElementById("movements-page-info").textContent =
    tf("common.page_info", { current: page, total: totalPages });
  document.getElementById("movements-prev").disabled = page <= 1;
  document.getElementById("movements-next").disabled = page >= totalPages;
}

/* ---------- Init ---------- */

async function initStocksPage() {
  const user = await getCurrentUser();
  stockState.role = user ? user.role : null;

  await loadQualities();
  await loadStocks();

  if (stockState.offline && typeof SAMPLE_STOCK_MOVEMENTS !== "undefined") {
    stockState.movements = SAMPLE_STOCK_MOVEMENTS.map((m) => ({ ...m }));
  }

  refreshFilters();
  renderStocksTable();
  await loadMovements(1);

  document.getElementById("filter-quality").addEventListener("change", (e) => {
    stockState.filterQuality = e.target.value;
    renderStocksTable();
  });
  document.getElementById("filter-thickness").addEventListener("change", (e) => {
    stockState.filterThickness = e.target.value;
    renderStocksTable();
  });

  document.getElementById("btn-print").addEventListener("click", () => {
    /* Current stock snapshot; no date range (spec). */
    if (!stockState.offline) window.location.href = "/api/print/stocks";
  });

  document.getElementById("btn-add-remove").addEventListener("click", openAddRemoveModal);
  document.getElementById("mode-add").addEventListener("click", () => setAddRemoveMode("ADD"));
  document.getElementById("mode-remove").addEventListener("click", () => setAddRemoveMode("REMOVE"));
  document.getElementById("ar-apply").addEventListener("click", applyAddRemove);
  document.getElementById("ar-cancel").addEventListener("click", () => closeModal("modal-add-remove"));

  document.getElementById("btn-add-quality").addEventListener("click", openQualityModal);
  document.getElementById("quality-apply").addEventListener("click", applyQuality);
  document.getElementById("quality-cancel").addEventListener("click", () => closeModal("modal-add-quality"));

  document.getElementById("edit-apply").addEventListener("click", applyEdit);
  document.getElementById("edit-cancel").addEventListener("click", () => closeModal("modal-edit"));

  document.getElementById("delete-apply").addEventListener("click", applyDelete);
  document.getElementById("delete-cancel").addEventListener("click", () => closeModal("modal-confirm-delete"));

  document.getElementById("movements-prev").addEventListener("click", () => {
    if (stockState.offline) {
      stockState.movementsPage -= 1;
      renderMovements();
    } else {
      loadMovements(stockState.movementsPage - 1);
    }
  });
  document.getElementById("movements-next").addEventListener("click", () => {
    if (stockState.offline) {
      stockState.movementsPage += 1;
      renderMovements();
    } else {
      loadMovements(stockState.movementsPage + 1);
    }
  });
}

document.addEventListener("DOMContentLoaded", initStocksPage);
