/*
 * Is Paneli - v0.5
 * Orders page - wired to the real API, with an in-memory fallback to
 * the sample data when the backend is not running.
 *
 * Spec highlights honored here:
 * - Filters apply only on "Uygula"; "Temizle" resets. The home page can
 *   preselect the status filter via ?status=CODE.
 * - Archive rule: DELIVERED orders live in section 3; selecting the
 *   DELIVERED filter pulls them into section 1 results.
 * - Card rows: 1) status + deduction warning left, note right;
 *   2) company — product; 3) column-aligned values; 4) creator ·
 *   date-time left, file right; 5) edit/delete left, undo/next right.
 * - Stock deduction is manual; the window is prefilled from the order,
 *   everything editable, only the quantity must be typed. No current
 *   stock / threshold line is shown.
 * - Recent movements: 15/page, latest 500; status changes show
 *   from -> to in detail.
 */

"use strict";

const STATUS_FLOW = ["NEW", "PREPARING", "READY", "DELIVERED"];

const orderState = {
  role: null,
  offline: false,
  orders: [],
  archive: [],
  qualities: [], /* [{ id, name }] */
  movements: [],
  movementsPage: 1,
  movementsTotalPages: 1,
  /* applied filters (only change on Uygula) */
  filterText: "",
  filterStatus: "",
  filterStart: "",
  filterEnd: "",
  editingId: null,
  deletingId: null,
  deductionId: null,
};

/* ---------- Mapping helpers ---------- */

function mapServerOrder(o) {
  return {
    id: o.id,
    company: o.company,
    product: o.product,
    quality: o.quality,
    thickness: o.thickness,
    size: o.size,
    quantity: o.quantity,
    price: o.price,
    status: o.status,
    note: o.note,
    fileCount: o.file_count || 0,
    deduction: o.deduction_status,
    createdBy: o.created_by_name,
    createdAt: formatDbDate(o.created_at),
  };
}

function mapServerMovement(m) {
  return {
    date: formatDbDate(m.created_at),
    user: m.user_name,
    type: m.type,
    company: m.company,
    product: m.product,
    fromStatus: m.from_status,
    toStatus: m.to_status,
  };
}

/* dd.mm.yyyy [hh:mm] -> yyyy-mm-dd (for offline date filtering) */
function dateKey(trDate) {
  const [d] = String(trDate).split(" ");
  const [day, month, year] = d.split(".");
  return year + "-" + month + "-" + day;
}

/* ---------- Loaders ---------- */

function filterQuery() {
  const params = new URLSearchParams();
  if (orderState.filterText !== "") params.set("text", orderState.filterText);
  if (orderState.filterStatus !== "") params.set("status", orderState.filterStatus);
  if (orderState.filterStart !== "") params.set("from", orderState.filterStart);
  if (orderState.filterEnd !== "") params.set("to", orderState.filterEnd);
  const s = params.toString();
  return s === "" ? "" : "?" + s;
}

async function loadQualities() {
  const { ok, status, body } = await apiRequest("/api/qualities");
  if (ok) {
    orderState.qualities = body.qualities;
    return;
  }
  if (status === 0 && typeof SAMPLE_QUALITIES !== "undefined") {
    orderState.offline = true;
    orderState.qualities = SAMPLE_QUALITIES.map((name, i) => ({ id: i + 1, name }));
  }
}

async function loadOrders() {
  if (orderState.offline) {
    if (orderState.orders.length === 0 && orderState.archive.length === 0) {
      loadSampleOrders();
    }
    renderOrders();
    return;
  }
  const { ok, status, body } = await apiRequest("/api/orders" + filterQuery());
  if (ok) {
    orderState.orders = body.orders.map(mapServerOrder);
    orderState.archive = body.archive.map(mapServerOrder);
  } else if (status === 0) {
    orderState.offline = true;
    loadSampleOrders();
  }
  renderOrders();
}

function loadSampleOrders() {
  if (typeof SAMPLE_ORDERS === "undefined") return;
  const all = SAMPLE_ORDERS.map((o) => ({ ...o }));
  orderState.orders = all.filter((o) => o.status !== "DELIVERED");
  orderState.archive = all.filter((o) => o.status === "DELIVERED");
}

async function loadMovements(page) {
  if (orderState.offline) {
    renderMovements();
    return;
  }
  const { ok, body } = await apiRequest("/api/orders/movements?page=" + (page || 1));
  if (ok) {
    orderState.movements = body.movements.map(mapServerMovement);
    orderState.movementsPage = body.page;
    orderState.movementsTotalPages = body.total_pages;
  }
  renderMovements();
}

/* Offline movement log */
function logMovementOffline(type, order, fromStatus, toStatus) {
  orderState.movements.unshift({
    date: nowStamp(),
    user: typeof CURRENT_USER !== "undefined" ? CURRENT_USER.name : "",
    type,
    company: order.company,
    product: order.product,
    fromStatus: fromStatus || null,
    toStatus: toStatus || null,
  });
  orderState.movementsPage = 1;
}

/* ---------- Filters (top bar; applied only on Uygula) ---------- */

function fillStatusFilter() {
  const select = document.getElementById("filter-status");
  select.innerHTML = "";
  const all = document.createElement("option");
  all.value = "";
  all.textContent = t("common.all");
  select.appendChild(all);
  STATUS_FLOW.forEach((code) => {
    const opt = document.createElement("option");
    opt.value = code;
    opt.textContent = t("order_status." + code);
    select.appendChild(opt);
  });
}

function readFiltersFromInputs() {
  orderState.filterText = document.getElementById("filter-text").value.trim().toLowerCase();
  orderState.filterStatus = document.getElementById("filter-status").value;
  orderState.filterStart = document.getElementById("filter-start").value;
  orderState.filterEnd = document.getElementById("filter-end").value;
}

function clearFilters() {
  document.getElementById("filter-text").value = "";
  document.getElementById("filter-status").value = "";
  document.getElementById("filter-start").value = "";
  document.getElementById("filter-end").value = "";
  readFiltersFromInputs();
}

/* Offline filtering mirrors the server behavior. */
function matchesFiltersOffline(order) {
  if (orderState.filterText !== "" &&
      !(order.company + " " + order.product).toLowerCase().includes(orderState.filterText)) {
    return false;
  }
  if (orderState.filterStatus !== "" && order.status !== orderState.filterStatus) return false;
  const key = dateKey(order.createdAt);
  if (orderState.filterStart !== "" && key < orderState.filterStart) return false;
  if (orderState.filterEnd !== "" && key > orderState.filterEnd) return false;
  return true;
}

/* ---------- Order card (5 rows) ---------- */

function buildOrderCard(order) {
  const card = document.createElement("div");
  card.className = "order-card";

  /* Row 1: status + deduction close together top-left; note top-right */
  const row1 = document.createElement("div");
  row1.className = "order-row";

  const statusSpan = document.createElement("span");
  statusSpan.className = "status-badge"; /* deduction-like shape, blue, inert */
  statusSpan.textContent = t("order_status." + order.status);
  row1.appendChild(statusSpan);

  if (order.deduction === "PENDING") {
    const dedBtn = document.createElement("button");
    dedBtn.type = "button";
    dedBtn.className = "btn-deduction";
    dedBtn.textContent = t("orders.deduction");
    dedBtn.addEventListener("click", () => openDeductionModal(order.id));
    row1.appendChild(dedBtn);
  }

  if (order.note) {
    const noteBtn = document.createElement("button");
    noteBtn.type = "button";
    noteBtn.className = "note-link to-right";
    noteBtn.textContent = t("orders.note");
    noteBtn.addEventListener("click", () => {
      document.getElementById("note-text").textContent = order.note;
      openModal("modal-note");
    });
    row1.appendChild(noteBtn);
  }
  card.appendChild(row1);

  /* Row 2: company — product */
  const row2 = document.createElement("div");
  row2.className = "order-row";
  const nameSpan = document.createElement("span");
  nameSpan.textContent = order.company + " — " + order.product;
  row2.appendChild(nameSpan);
  card.appendChild(row2);

  /* Row 3: column-aligned values (shared .order-cols grid) */
  const row3 = document.createElement("div");
  row3.className = "order-row order-cols";
  [order.quality, order.thickness, order.size, order.quantity, order.price]
    .forEach((value) => {
      const span = document.createElement("span");
      span.textContent = String(value);
      row3.appendChild(span);
    });
  card.appendChild(row3);

  /* Row 4: creator · date-time left; file right */
  const row4 = document.createElement("div");
  row4.className = "order-row";

  const creatorSpan = document.createElement("span");
  creatorSpan.textContent = order.createdBy;
  const sep4 = document.createElement("span");
  sep4.className = "dot-sep";
  sep4.textContent = "·";
  const dateSpan = document.createElement("span");
  dateSpan.textContent = order.createdAt;
  row4.append(creatorSpan, sep4, dateSpan);

  const fileCount = orderState.offline ? (order.file ? 1 : 0) : order.fileCount;
  if (fileCount > 0) {
    /* "Dosyalar (N)": opens the dated file list window. Same-name files
       are independent uploads told apart by their upload timestamp. */
    const filesBtn = document.createElement("button");
    filesBtn.type = "button";
    filesBtn.className = "to-right";
    filesBtn.textContent = tf("orders.files_count", { count: fileCount });
    filesBtn.addEventListener("click", () => openFilesModal(order));
    row4.appendChild(filesBtn);
  }
  card.appendChild(row4);

  /* Row 5: edit + delete bottom-left; undo + next bottom-right */
  const row5 = document.createElement("div");
  row5.className = "order-row order-actions";

  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.textContent = t("common.edit");
  editBtn.addEventListener("click", () => openOrderModal(order.id));
  row5.appendChild(editBtn);

  if (orderState.role === "ADMIN") {
    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.textContent = t("common.delete");
    deleteBtn.addEventListener("click", () => {
      orderState.deletingId = order.id;
      openModal("modal-delete");
    });
    row5.appendChild(deleteBtn);
  }

  const rightWrap = document.createElement("div");
  rightWrap.className = "action-right";

  const flowIndex = STATUS_FLOW.indexOf(order.status);

  if (flowIndex > 0) {
    const undoBtn = document.createElement("button");
    undoBtn.type = "button";
    undoBtn.textContent = t("orders.undo");
    undoBtn.addEventListener("click", () => changeStatus(order, STATUS_FLOW[flowIndex - 1]));
    rightWrap.appendChild(undoBtn);
  }

  if (flowIndex < STATUS_FLOW.length - 1) {
    const nextCode = STATUS_FLOW[flowIndex + 1];
    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.textContent = tf("orders.next_status", { status: t("order_status." + nextCode) });
    nextBtn.addEventListener("click", () => changeStatus(order, nextCode));
    rightWrap.appendChild(nextBtn);
  }

  row5.appendChild(rightWrap);
  card.appendChild(row5);

  return card;
}

function renderOrders() {
  const activeWrap = document.getElementById("active-orders");
  const archiveWrap = document.getElementById("archive-orders");
  activeWrap.innerHTML = "";
  archiveWrap.innerHTML = "";

  let active = orderState.orders;
  let archive = orderState.archive;

  if (orderState.offline) {
    /* The server applies filters + the archive rule itself; offline we
       mirror them here. */
    const all = orderState.orders.concat(orderState.archive);
    const filtered = all.filter(matchesFiltersOffline);
    active =
      orderState.filterStatus === "DELIVERED"
        ? filtered
        : filtered.filter((o) => o.status !== "DELIVERED");
    archive = all.filter((o) => o.status === "DELIVERED");
  }

  active.forEach((order) => activeWrap.appendChild(buildOrderCard(order)));
  archive.forEach((order) => archiveWrap.appendChild(buildOrderCard(order)));
}

/* ---------- Status flow ---------- */

async function changeStatus(order, toCode) {
  if (orderState.offline) {
    logMovementOffline("STATUS", order, order.status, toCode);
    order.status = toCode;
    /* keep the two offline lists consistent */
    const all = orderState.orders.concat(orderState.archive);
    orderState.orders = all.filter((o) => o.status !== "DELIVERED");
    orderState.archive = all.filter((o) => o.status === "DELIVERED");
    renderOrders();
    renderMovements();
    return;
  }
  await apiRequest("/api/orders/" + order.id + "/status", {
    method: "PUT",
    body: JSON.stringify({ status: toCode }),
  });
  await loadOrders();
  loadMovements(1);
}

/* ---------- Create / edit window ---------- */

function fillQualitySelect() {
  const select = document.getElementById("order-quality");
  select.innerHTML = "";
  orderState.qualities.forEach((q) => {
    const opt = document.createElement("option");
    opt.value = q.name;
    opt.textContent = q.name;
    select.appendChild(opt);
  });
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

function openOrderModal(id) {
  orderState.editingId = id || null;
  fillQualitySelect();
  showModalError("order-error", null);

  const title = document.getElementById("order-modal-title");
  title.textContent = id ? t("common.edit") : t("orders.new_order");

  const order = id
    ? orderState.orders.concat(orderState.archive).find((o) => o.id === id)
    : null;

  document.getElementById("order-company").value = order ? order.company : "";
  document.getElementById("order-product").value = order ? order.product : "";
  if (order) document.getElementById("order-quality").value = order.quality;
  document.getElementById("order-thickness").value = order ? order.thickness : "";
  document.getElementById("order-size").value = order ? order.size : "";
  document.getElementById("order-quantity").value = order ? order.quantity : "";
  document.getElementById("order-price").value = order ? order.price : "";
  document.getElementById("order-note").value = order && order.note ? order.note : "";
  document.getElementById("order-file").value = "";

  openModal("modal-order");
}

async function applyOrder() {
  const company = document.getElementById("order-company").value.trim();
  const product = document.getElementById("order-product").value.trim();
  const quality = document.getElementById("order-quality").value;
  const thickness = document.getElementById("order-thickness").value.trim();
  const size = document.getElementById("order-size").value.trim();
  const quantity = parseInt(document.getElementById("order-quantity").value, 10);
  const price = document.getElementById("order-price").value.trim();
  const note = document.getElementById("order-note").value.trim();
  const fileInput = document.getElementById("order-file");

  if (company === "" || product === "" || !quality || thickness === "" ||
      size === "" || isNaN(quantity) || quantity <= 0 || price === "") {
    return;
  }

  const editing = orderState.editingId
    ? orderState.orders.concat(orderState.archive).find((o) => o.id === orderState.editingId)
    : null;

  if (orderState.offline) {
    if (editing) {
      Object.assign(editing, {
        company, product, quality,
        thickness: parseFloat(thickness.replace(",", ".")),
        size, quantity, price,
        note: note || null,
      });
      logMovementOffline("EDITED", editing, null, null);
    } else {
      const all = orderState.orders.concat(orderState.archive);
      const order = {
        id: Math.max(0, ...all.map((o) => o.id)) + 1,
        company, product, quality,
        thickness: parseFloat(thickness.replace(",", ".")),
        size, quantity, price,
        status: "NEW", deduction: "PENDING",
        note: note || null, file: fileName,
        createdBy: typeof CURRENT_USER !== "undefined" ? CURRENT_USER.name : "",
        createdAt: nowStamp(),
      };
      orderState.orders.unshift(order);
      logMovementOffline("CREATED", order, null, null);
    }
    orderState.editingId = null;
    closeModal("modal-order");
    renderOrders();
    renderMovements();
    return;
  }

  const payload = {
    company, product, quality, thickness, size, quantity, price,
    note,
  };

  const result = editing
    ? await apiRequest("/api/orders/" + editing.id, { method: "PUT", body: JSON.stringify(payload) })
    : await apiRequest("/api/orders", { method: "POST", body: JSON.stringify(payload) });

  if (!result.ok) {
    showModalError("order-error", "common.error_generic");
    return;
  }

  /* Attachments (.dxf / .pdf) go to local server storage. Uploads are
     append-only: earlier files are never replaced or deleted. */
  for (const file of fileInput.files) {
    const orderId = editing ? editing.id : result.body.order.id;
    const form = new FormData();
    form.append("file", file);
    const uploaded = await fetch("/api/orders/" + orderId + "/file", {
      method: "POST",
      body: form,
    }).then((r) => r.ok).catch(() => false);
    if (!uploaded) {
      showModalError("order-error", "orders.error_file_upload");
      await loadOrders();
      return;
    }
  }

  orderState.editingId = null;
  closeModal("modal-order");
  await loadOrders();
  loadMovements(1);
}

/* ---------- Delete (ADMIN, confirmed) ---------- */

async function applyDelete() {
  if (orderState.deletingId) {
    if (orderState.offline) {
      const order = orderState.orders.concat(orderState.archive)
        .find((o) => o.id === orderState.deletingId);
      if (order) logMovementOffline("DELETED", order, null, null);
      orderState.orders = orderState.orders.filter((o) => o.id !== orderState.deletingId);
      orderState.archive = orderState.archive.filter((o) => o.id !== orderState.deletingId);
    } else {
      await apiRequest("/api/orders/" + orderState.deletingId, { method: "DELETE" });
      await loadOrders();
      loadMovements(1);
    }
  }
  orderState.deletingId = null;
  closeModal("modal-delete");
  if (orderState.offline) {
    renderOrders();
    renderMovements();
  }
}

/* ---------- Stock deduction window ---------- */

const DEDUCTION_ERROR_KEYS = {
  STOCK_NOT_FOUND: "stocks.error_not_found",
  INSUFFICIENT_STOCK: "stocks.error_insufficient",
};

function openDeductionModal(id) {
  const order = orderState.orders.find((o) => o.id === id);
  if (!order) return;
  orderState.deductionId = id;

  /* Prefilled from the order; everything editable; the user only has to
     type the quantity. */
  const qualitySelect = document.getElementById("ded-quality");
  qualitySelect.innerHTML = "";
  orderState.qualities.forEach((q) => {
    const opt = document.createElement("option");
    opt.value = q.name;
    opt.textContent = q.name;
    qualitySelect.appendChild(opt);
  });
  qualitySelect.value = order.quality;
  document.getElementById("ded-thickness").value = order.thickness;
  document.getElementById("ded-size").value = order.size;
  document.getElementById("ded-quantity").value = "";
  showModalError("ded-error", null);

  openModal("modal-deduction");
}

async function applyDeduction() {
  const order = orderState.orders.find((o) => o.id === orderState.deductionId);
  if (!order) return;

  const quality = document.getElementById("ded-quality").value;
  const thickness = document.getElementById("ded-thickness").value.trim();
  const size = document.getElementById("ded-size").value.trim();
  const quantity = parseInt(document.getElementById("ded-quantity").value, 10);
  if (!quality || thickness === "" || size === "" || isNaN(quantity) || quantity <= 0) return;

  if (orderState.offline) {
    order.deduction = "DONE";
    logMovementOffline("DEDUCTED", order, null, null);
    orderState.deductionId = null;
    closeModal("modal-deduction");
    renderOrders();
    renderMovements();
    return;
  }

  const { ok, body } = await apiRequest("/api/orders/" + order.id + "/deduction", {
    method: "PUT",
    body: JSON.stringify({ quality, thickness, size, quantity }),
  });

  if (!ok) {
    showModalError("ded-error", DEDUCTION_ERROR_KEYS[body.error] || "common.error_generic");
    return;
  }

  orderState.deductionId = null;
  closeModal("modal-deduction");
  await loadOrders();
  loadMovements(1);
}

async function skipDeduction() {
  const order = orderState.orders.find((o) => o.id === orderState.deductionId);
  if (!order) return;

  if (orderState.offline) {
    order.deduction = "NOT_NEEDED";
    logMovementOffline("NO_DEDUCTION", order, null, null);
  } else {
    await apiRequest("/api/orders/" + order.id + "/deduction", {
      method: "PUT",
      body: JSON.stringify({ not_needed: true }),
    });
    await loadOrders();
    loadMovements(1);
  }
  orderState.deductionId = null;
  closeModal("modal-deduction");
  if (orderState.offline) {
    renderOrders();
    renderMovements();
  }
}

/* ---------- Recent movements ---------- */

function movementText(m) {
  const params = { company: m.company, product: m.product };
  switch (m.type) {
    case "CREATED":
      return tf("orders.movement_created", params);
    case "EDITED":
      return tf("orders.movement_edited", params);
    case "DELETED":
      return tf("orders.movement_deleted", params);
    case "DEDUCTED":
      return tf("orders.movement_deducted", params);
    case "NO_DEDUCTION":
      return tf("orders.movement_no_deduction", params);
    case "STATUS":
      return tf("orders.movement_status", {
        ...params,
        from: t("order_status." + m.fromStatus),
        to: t("order_status." + m.toStatus),
      });
    default:
      return "";
  }
}

function renderMovements() {
  let rows;
  let page;
  let totalPages;

  if (orderState.offline) {
    const limit = orderState.movements.slice(0, 500);
    totalPages = Math.max(1, Math.ceil(limit.length / 15));
    page = Math.min(orderState.movementsPage, totalPages);
    orderState.movementsPage = page;
    rows = limit.slice((page - 1) * 15, (page - 1) * 15 + 15);
  } else {
    rows = orderState.movements;
    page = orderState.movementsPage;
    totalPages = orderState.movementsTotalPages;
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


/* ---------- Files window ("Dosyalar (N)") ---------- */

async function openFilesModal(order) {
  const listEl = document.getElementById("files-list");
  listEl.innerHTML = "";

  let files = [];
  if (orderState.offline) {
    files = order.file
      ? [{ id: 0, file_name: order.file, created_at: order.createdAt }]
      : [];
  } else {
    const { ok, body } = await apiRequest("/api/orders/" + order.id + "/files");
    if (ok) files = body.files;
  }

  files.forEach((file) => {
    const li = document.createElement("li");
    if (orderState.offline) {
      const span = document.createElement("span");
      span.textContent = file.file_name + " — " + file.created_at;
      li.appendChild(span);
    } else {
      const link = document.createElement("a");
      link.href = "/api/files/order-file/" + file.id;
      link.textContent = file.file_name + " — " + formatDbDate(file.created_at);
      li.appendChild(link);
    }
    listEl.appendChild(li);
  });

  openModal("modal-files");
}

/* ---------- Print (ADMIN; Word outputs) ---------- */


let printTarget = null; /* "ACTIVE" | "ARCHIVE" */

/* The window asks for the date range (spec). For the active output the
   screen date filters are offered as the starting values. */
function openPrintModal(target) {
  if (orderState.offline) return; /* needs the backend */
  printTarget = target;
  document.getElementById("print-from").value =
    target === "ACTIVE" ? (orderState.filterStart || "") : "";
  document.getElementById("print-to").value =
    target === "ACTIVE" ? (orderState.filterEnd || "") : "";
  openModal("modal-print");
}

function applyPrint() {
  const from = document.getElementById("print-from").value;
  const to = document.getElementById("print-to").value;
  const params = new URLSearchParams();
  if (from) params.set("from", from);
  if (to) params.set("to", to);

  let url;
  if (printTarget === "ARCHIVE") {
    url = "/api/print/orders-archive";
  } else {
    /* Active output respects the applied screen filters (spec). */
    url = "/api/print/orders";
    if (orderState.filterText) params.set("text", orderState.filterText);
    if (orderState.filterStatus) params.set("status", orderState.filterStatus);
  }

  const query = params.toString();
  closeModal("modal-print");
  window.location.href = url + (query ? "?" + query : "");
}

/* ---------- Init ---------- */

async function initOrdersPage() {
  const user = await getCurrentUser();
  orderState.role = user ? user.role : null;

  fillStatusFilter();

  /* The home page links here with ?status=CODE preselected. */
  const urlStatus = new URLSearchParams(window.location.search).get("status");
  if (urlStatus && STATUS_FLOW.includes(urlStatus)) {
    document.getElementById("filter-status").value = urlStatus;
  }
  readFiltersFromInputs();

  await loadQualities();
  await loadOrders();

  if (orderState.offline && typeof SAMPLE_ORDER_MOVEMENTS !== "undefined" &&
      orderState.movements.length === 0) {
    orderState.movements = SAMPLE_ORDER_MOVEMENTS.map((m) => ({
      date: m.date,
      user: m.user,
      type: m.type,
      company: m.company,
      product: m.product,
      fromStatus: m.fromStatus || m.from || null,
      toStatus: m.toStatus || m.to || null,
    }));
  }
  await loadMovements(1);

  document.getElementById("filter-apply").addEventListener("click", () => {
    readFiltersFromInputs();
    loadOrders();
  });
  document.getElementById("filter-clear").addEventListener("click", () => {
    clearFilters();
    loadOrders();
  });

  document.getElementById("btn-print").addEventListener("click", () => openPrintModal("ACTIVE"));
  document.getElementById("btn-print-archive").addEventListener("click", () => openPrintModal("ARCHIVE"));

  document.getElementById("btn-new-order").addEventListener("click", () => openOrderModal(null));
  document.getElementById("order-apply").addEventListener("click", applyOrder);
  document.getElementById("order-cancel").addEventListener("click", () => closeModal("modal-order"));

  document.getElementById("note-close").addEventListener("click", () => closeModal("modal-note"));

  document.getElementById("ded-apply").addEventListener("click", applyDeduction);
  document.getElementById("ded-skip").addEventListener("click", skipDeduction);
  document.getElementById("ded-cancel").addEventListener("click", () => closeModal("modal-deduction"));

  document.getElementById("delete-apply").addEventListener("click", applyDelete);
  document.getElementById("delete-cancel").addEventListener("click", () => closeModal("modal-delete"));

  document.getElementById("files-close").addEventListener("click", () => closeModal("modal-files"));

  document.getElementById("print-apply").addEventListener("click", applyPrint);
  document.getElementById("print-cancel").addEventListener("click", () => closeModal("modal-print"));

  document.getElementById("movements-prev").addEventListener("click", () => {
    if (orderState.offline) {
      orderState.movementsPage -= 1;
      renderMovements();
    } else {
      loadMovements(orderState.movementsPage - 1);
    }
  });
  document.getElementById("movements-next").addEventListener("click", () => {
    if (orderState.offline) {
      orderState.movementsPage += 1;
      renderMovements();
    } else {
      loadMovements(orderState.movementsPage + 1);
    }
  });
}

document.addEventListener("DOMContentLoaded", initOrdersPage);
