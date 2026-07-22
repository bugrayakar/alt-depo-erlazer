/*
 * Is Paneli - v0.5
 * Products page.
 *
 * - Products and stocks are fully independent: no relation, no sync.
 * - Search covers product code, name and quality; heat/paint filters
 *   use canonical YES | NO | PARTIAL codes.
 * - Quantity editing: minus on the left of the amount, plus on the right.
 *   Either opens a window asking for the amount and the reason; both
 *   are required.
 *
 * Wired to the real API, with an in-memory fallback to the
 * sample data when the backend is not running (static review mode).
 */

"use strict";

const PRODUCT_MOVEMENTS_PER_PAGE = 15;
const PRODUCT_MOVEMENTS_DISPLAY_LIMIT = 500;

const TRISTATE_CODES = ["YES", "NO", "PARTIAL"];

const productState = {
  offline: false,
  products: [],
  qualities: [], /* names */
  movements: [],
  movementsTotalPages: 1,
  filterSearch: "",
  filterHeat: "",
  filterPaint: "",
  movementsPage: 1,
  editingId: null,
  deletingId: null,
  qtyProductId: null,
  qtyDirection: null, /* "INCREASE" | "DECREASE" */
};

/* ---------- Loaders (API first, sample fallback) ---------- */

async function loadProducts() {
  const { ok, status, body } = await apiRequest("/api/products");
  if (ok) {
    productState.products = body.products.map((p) => ({
      id: p.id, code: p.code, name: p.name, quantity: p.quantity,
      quality: p.quality, price: p.price, heat: p.heat, paint: p.paint,
      photo: (p.photo_count || 0) > 0,
    }));
    return;
  }
  if (status === 0 && typeof SAMPLE_PRODUCTS !== "undefined") {
    productState.offline = true;
    productState.products = SAMPLE_PRODUCTS.map((p) => ({ ...p }));
  }
}

async function loadProductQualities() {
  const { ok, body } = await apiRequest("/api/qualities");
  if (ok) {
    productState.qualities = body.qualities.map((q) => q.name);
    return;
  }
  if (typeof SAMPLE_QUALITIES !== "undefined") {
    productState.qualities = [...SAMPLE_QUALITIES];
  }
}

async function loadMovements(page) {
  if (productState.offline) {
    renderMovements();
    return;
  }
  const { ok, body } = await apiRequest("/api/products/movements?page=" + (page || 1));
  if (ok) {
    productState.movements = body.movements.map((m) => ({
      date: formatDbDate(m.created_at),
      user: m.user_name,
      type: m.type,
      code: m.code,
      name: m.name,
      quantity: m.quantity,
      reason: m.reason,
    }));
    productState.movementsPage = body.page;
    productState.movementsTotalPages = body.total_pages;
  }
  renderMovements();
}

/* ---------- Helpers ---------- */

function fillTristateSelect(selectEl, includeAll) {
  selectEl.innerHTML = "";
  if (includeAll) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = t("common.all");
    selectEl.appendChild(opt);
  }
  TRISTATE_CODES.forEach((code) => {
    const opt = document.createElement("option");
    opt.value = code;
    opt.textContent = t("tristate." + code);
    selectEl.appendChild(opt);
  });
}

function logMovementOffline(type, product, quantity, reason) {
  productState.movements.unshift({
    date: nowStamp(),
    user: typeof CURRENT_USER !== "undefined" ? CURRENT_USER.name : "",
    type,
    code: product.code,
    name: product.name,
    quantity: quantity || null,
    reason: reason || null,
  });
  productState.movementsPage = 1;
  renderMovements();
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

/* ---------- Filters (live) ---------- */

function matchesFilters(product) {
  if (productState.filterSearch !== "") {
    const haystack = (product.code + " " + product.name + " " + product.quality).toLowerCase();
    if (!haystack.includes(productState.filterSearch)) return false;
  }
  if (productState.filterHeat !== "" && product.heat !== productState.filterHeat) return false;
  if (productState.filterPaint !== "" && product.paint !== productState.filterPaint) return false;
  return true;
}

/* ---------- Section 1: products ---------- */

function renderProductsTable() {
  const tbody = document.getElementById("products-tbody");
  tbody.innerHTML = "";

  productState.products
    .filter(matchesFilters)
    .sort((a, b) => a.code.localeCompare(b.code, "tr"))
    .forEach((product) => {
      const tr = document.createElement("tr");

      /* Photo: real image from local storage when present; gray box otherwise. */
      const photoTd = document.createElement("td");
      if (!productState.offline && product.photo) {
        const img = document.createElement("img");
        img.className = "product-photo";
        img.src = "/api/files/product/" + product.id;
        img.alt = product.code;
        photoTd.appendChild(img);
      } else {
        const photoBox = document.createElement("span");
        photoBox.className = "product-photo";
        photoTd.appendChild(photoBox);
      }
      tr.appendChild(photoTd);

      const codeTd = document.createElement("td");
      codeTd.textContent = product.code;
      tr.appendChild(codeTd);

      const nameTd = document.createElement("td");
      nameTd.textContent = product.name;
      tr.appendChild(nameTd);

      /* Quantity: minus on the left, plus on the right */
      const qtyTd = document.createElement("td");
      const qtyWrap = document.createElement("div");
      qtyWrap.className = "qty-cell";

      const minusBtn = document.createElement("button");
      minusBtn.type = "button";
      minusBtn.className = "qty-minus";
      minusBtn.textContent = "-";
      minusBtn.addEventListener("click", () => openQtyModal(product.id, "DECREASE"));

      const qtySpan = document.createElement("span");
      qtySpan.textContent = String(product.quantity);

      const plusBtn = document.createElement("button");
      plusBtn.type = "button";
      plusBtn.className = "qty-plus";
      plusBtn.textContent = "+";
      plusBtn.addEventListener("click", () => openQtyModal(product.id, "INCREASE"));

      qtyWrap.append(minusBtn, qtySpan, plusBtn);
      qtyTd.appendChild(qtyWrap);
      tr.appendChild(qtyTd);

      const qualityTd = document.createElement("td");
      qualityTd.textContent = product.quality;
      tr.appendChild(qualityTd);

      const heatTd = document.createElement("td");
      heatTd.textContent = t("tristate." + product.heat);
      tr.appendChild(heatTd);

      const paintTd = document.createElement("td");
      paintTd.textContent = t("tristate." + product.paint);
      tr.appendChild(paintTd);

      /* Right of the card: edit · delete (admin only) */
      const actionsTd = document.createElement("td");
      const wrap = document.createElement("div");
      wrap.className = "cell-actions";

      if (productState.role === "ADMIN") {

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.textContent = t("common.edit");
      editBtn.addEventListener("click", () => openEditModal(product.id));

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.textContent = t("common.delete");
      deleteBtn.addEventListener("click", () => {
        productState.deletingId = product.id;
        openModal("modal-delete");
      });

      wrap.append(editBtn, deleteBtn);
      }
      actionsTd.appendChild(wrap);
      tr.appendChild(actionsTd);

      tbody.appendChild(tr);
    });
}

/* ---------- Quantity change window ---------- */

function openQtyModal(id, direction) {
  productState.qtyProductId = id;
  productState.qtyDirection = direction;

  document.getElementById("qty-modal-title").textContent =
    t(direction === "INCREASE" ? "products.increase_title" : "products.decrease_title");

  const amountField = document.getElementById("qty-amount");
  const reasonField = document.getElementById("qty-reason");
  amountField.value = "";
  reasonField.value = "";
  amountField.closest(".form-field").classList.remove("has-error");
  reasonField.closest(".form-field").classList.remove("has-error");

  openModal("modal-qty");
}

async function applyQtyChange() {
  const product = productState.products.find((p) => p.id === productState.qtyProductId);
  if (!product) return;

  const amountField = document.getElementById("qty-amount");
  const reasonField = document.getElementById("qty-reason");
  const amount = parseInt(amountField.value, 10);
  const reason = reasonField.value.trim();

  /* Both fields are required */
  const amountValid = !isNaN(amount) && amount > 0;
  const reasonValid = reason !== "";
  amountField.closest(".form-field").classList.toggle("has-error", !amountValid);
  reasonField.closest(".form-field").classList.toggle("has-error", !reasonValid);
  if (!amountValid || !reasonValid) return;

  if (productState.offline) {
    if (productState.qtyDirection === "INCREASE") {
      product.quantity += amount;
      logMovementOffline("INCREASED", product, amount, reason);
    } else {
      if (product.quantity < amount) {
        amountField.closest(".form-field").classList.add("has-error");
        return;
      }
      product.quantity -= amount;
      logMovementOffline("DECREASED", product, amount, reason);
    }
  } else {
    const { ok } = await apiRequest("/api/products/" + product.id + "/quantity", {
      method: "PUT",
      body: JSON.stringify({
        direction: productState.qtyDirection,
        quantity: amount,
        reason,
      }),
    });
    if (!ok) {
      amountField.closest(".form-field").classList.add("has-error");
      return;
    }
    await loadProducts();
    loadMovements(1);
  }

  productState.qtyProductId = null;
  productState.qtyDirection = null;
  closeModal("modal-qty");
  renderProductsTable();
}

/* ---------- Add product ---------- */

function openAddModal() {
  showModalError("add-error", null);
  fillSelect(document.getElementById("add-quality"), productState.qualities, false);
  fillTristateSelect(document.getElementById("add-heat"), false);
  fillTristateSelect(document.getElementById("add-paint"), false);

  ["add-code", "add-name", "add-quantity", "add-price"].forEach((id) => {
    document.getElementById(id).value = "";
  });
  document.getElementById("add-photo").value = "";

  openModal("modal-add");
}

async function applyAdd() {
  const code = document.getElementById("add-code").value.trim();
  const name = document.getElementById("add-name").value.trim();
  const quantity = parseInt(document.getElementById("add-quantity").value, 10);
  const quality = document.getElementById("add-quality").value;
  const price = document.getElementById("add-price").value.trim();
  const heat = document.getElementById("add-heat").value;
  const paint = document.getElementById("add-paint").value;
  const photoInput = document.getElementById("add-photo");
  const photo = photoInput.files.length > 0 ? photoInput.files[0].name : null;

  if (code === "" || name === "" || isNaN(quantity) || quantity < 0 ||
      !quality || price === "" || !heat || !paint) {
    return; /* invalid input; real validation messages arrive with the backend phase */
  }

  if (productState.offline) {
    const product = {
      id: Math.max(0, ...productState.products.map((p) => p.id)) + 1,
      code, name, quantity, quality, price, heat, paint, photo,
    };
    productState.products.push(product);
    logMovementOffline("CREATED", product);
    closeModal("modal-add");
    renderProductsTable();
    return;
  }

  const result = await apiRequest("/api/products", {
    method: "POST",
    body: JSON.stringify({ code, name, quantity, quality, price, heat, paint }),
  });
  if (!result.ok) {
    showModalError("add-error", "common.error_generic");
    return;
  }

  /* Photo goes to local server storage through the app. */
  if (photoInput.files.length > 0) {
    const form = new FormData();
    form.append("photo", photoInput.files[0]);
    const uploaded = await fetch("/api/products/" + result.body.id + "/photo", {
      method: "POST",
      body: form,
    }).then((r) => r.ok).catch(() => false);
    if (!uploaded) {
      showModalError("add-error", "products.error_photo_upload");
      await loadProducts();
      renderProductsTable();
      return;
    }
  }

  closeModal("modal-add");
  await loadProducts();
  renderProductsTable();
  loadMovements(1);
}

/* ---------- Edit product (fields per spec) ---------- */

function openEditModal(id) {
  showModalError("edit-error", null);
  const product = productState.products.find((p) => p.id === id);
  if (!product) return;
  productState.editingId = id;

  fillSelect(document.getElementById("edit-quality"), productState.qualities, false);
  fillTristateSelect(document.getElementById("edit-heat"), false);
  fillTristateSelect(document.getElementById("edit-paint"), false);

  document.getElementById("edit-code").value = product.code;
  document.getElementById("edit-quantity").value = product.quantity;
  document.getElementById("edit-quality").value = product.quality;
  document.getElementById("edit-price").value = product.price;
  document.getElementById("edit-heat").value = product.heat;
  document.getElementById("edit-paint").value = product.paint;

  openModal("modal-edit");
}

async function applyEdit() {
  const product = productState.products.find((p) => p.id === productState.editingId);
  if (!product) return;

  const code = document.getElementById("edit-code").value.trim();
  const quantity = parseInt(document.getElementById("edit-quantity").value, 10);
  const quality = document.getElementById("edit-quality").value;
  const price = document.getElementById("edit-price").value.trim();
  const heat = document.getElementById("edit-heat").value;
  const paint = document.getElementById("edit-paint").value;

  if (code === "" || isNaN(quantity) || quantity < 0 || !quality || price === "") {
    return;
  }

  if (productState.offline) {
    Object.assign(product, { code, quantity, quality, price, heat, paint });
    logMovementOffline("EDITED", product);
    productState.editingId = null;
    closeModal("modal-edit");
    renderProductsTable();
    return;
  }

  const { ok } = await apiRequest("/api/products/" + product.id, {
    method: "PUT",
    body: JSON.stringify({ code, quantity, quality, price, heat, paint }),
  });
  if (!ok) {
    showModalError("edit-error", "common.error_generic");
    return;
  }

  productState.editingId = null;
  closeModal("modal-edit");
  await loadProducts();
  renderProductsTable();
  loadMovements(1);
}

/* ---------- Delete ---------- */

async function applyDelete() {
  const product = productState.products.find((p) => p.id === productState.deletingId);
  if (product) {
    if (productState.offline) {
      productState.products = productState.products.filter((p) => p.id !== product.id);
      logMovementOffline("DELETED", product);
    } else {
      await apiRequest("/api/products/" + product.id, { method: "DELETE" });
      await loadProducts();
      loadMovements(1);
    }
  }
  productState.deletingId = null;
  closeModal("modal-delete");
  renderProductsTable();
}

/* ---------- Section 2: recent movements ---------- */

function movementText(m) {
  const params = { code: m.code, name: m.name, quantity: m.quantity, reason: m.reason };
  switch (m.type) {
    case "CREATED":
      return tf("products.movement_created", params);
    case "EDITED":
      return tf("products.movement_edited", params);
    case "DELETED":
      return tf("products.movement_deleted", params);
    case "INCREASED":
      return tf("products.movement_increased", params);
    case "DECREASED":
      return tf("products.movement_decreased", params);
    default:
      return "";
  }
}

function renderMovements() {
  let rows;
  let page;
  let pageCount;

  if (productState.offline) {
    const visibleRows = productState.movements.slice(0, PRODUCT_MOVEMENTS_DISPLAY_LIMIT);
    pageCount = Math.max(1, Math.ceil(visibleRows.length / PRODUCT_MOVEMENTS_PER_PAGE));
    page = Math.min(productState.movementsPage, pageCount);
    productState.movementsPage = page;
    const start = (page - 1) * PRODUCT_MOVEMENTS_PER_PAGE;
    rows = visibleRows.slice(start, start + PRODUCT_MOVEMENTS_PER_PAGE);
  } else {
    rows = productState.movements;
    page = productState.movementsPage;
    pageCount = productState.movementsTotalPages;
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
    tf("common.page_info", { current: page, total: pageCount });
  document.getElementById("movements-prev").disabled = page <= 1;
  document.getElementById("movements-next").disabled = page >= pageCount;
}

/* ---------- Init ---------- */

async function initProductsPage() {
  const user = await getCurrentUser();
  productState.role = user ? user.role : null;
  fillTristateSelect(document.getElementById("filter-heat"), true);
  fillTristateSelect(document.getElementById("filter-paint"), true);

  await loadProducts();
  await loadProductQualities();
  if (productState.offline && typeof SAMPLE_PRODUCT_MOVEMENTS !== "undefined") {
    productState.movements = SAMPLE_PRODUCT_MOVEMENTS.map((m) => ({ ...m }));
  }

  renderProductsTable();
  await loadMovements(1);

  document.getElementById("filter-search").addEventListener("input", (e) => {
    productState.filterSearch = e.target.value.trim().toLowerCase();
    renderProductsTable();
  });
  document.getElementById("filter-heat").addEventListener("change", (e) => {
    productState.filterHeat = e.target.value;
    renderProductsTable();
  });
  document.getElementById("filter-paint").addEventListener("change", (e) => {
    productState.filterPaint = e.target.value;
    renderProductsTable();
  });

  document.getElementById("btn-print").addEventListener("click", () => {
    /* No date range (spec). */
    if (!productState.offline) window.location.href = "/api/print/products";
  });

  document.getElementById("btn-add").addEventListener("click", openAddModal);
  document.getElementById("add-apply").addEventListener("click", applyAdd);
  document.getElementById("add-cancel").addEventListener("click", () => closeModal("modal-add"));

  document.getElementById("qty-apply").addEventListener("click", applyQtyChange);
  document.getElementById("qty-cancel").addEventListener("click", () => closeModal("modal-qty"));

  document.getElementById("edit-apply").addEventListener("click", applyEdit);
  document.getElementById("edit-cancel").addEventListener("click", () => closeModal("modal-edit"));

  document.getElementById("delete-apply").addEventListener("click", applyDelete);
  document.getElementById("delete-cancel").addEventListener("click", () => closeModal("modal-delete"));

  document.getElementById("movements-prev").addEventListener("click", () => {
    if (productState.offline) {
      productState.movementsPage -= 1;
      renderMovements();
    } else {
      loadMovements(productState.movementsPage - 1);
    }
  });
  document.getElementById("movements-next").addEventListener("click", () => {
    if (productState.offline) {
      productState.movementsPage += 1;
      renderMovements();
    } else {
      loadMovements(productState.movementsPage + 1);
    }
  });
}

document.addEventListener("DOMContentLoaded", initProductsPage);
