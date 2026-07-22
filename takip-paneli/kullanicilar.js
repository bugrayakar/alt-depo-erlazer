/*
 * Is Paneli - v0.5
 * Users page - wired to the real API (ADMIN only; the API enforces the
 * role, this page additionally redirects non-admins to the home page).
 *
 * - Columns: name | username | role, edit button on the far right.
 * - Edit window: name, username, role, password (empty = unchanged),
 *   active/passive, and permanent delete behind a confirmation window.
 * - The admin cannot delete their own account: the delete button is not
 *   shown for the current user (the API blocks it as well).
 * - Passive users are shown muted.
 */

"use strict";

const ROLE_CODES = ["ADMIN", "STAFF"];
const STATE_CODES = ["ACTIVE", "PASSIVE"];

const userState = {
  users: [],
  me: null,
  offline: false, /* static review without the backend: in-memory data */
  editingId: null,
  deletingId: null,
};

/* ---------- API helpers ---------- */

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

function errorKeyFor(body) {
  if (body && body.error === "USERNAME_TAKEN") return "users.error_username_taken";
  return "common.error_generic";
}

/* ---------- Select helpers ---------- */

function fillRoleSelect(selectEl) {
  selectEl.innerHTML = "";
  ROLE_CODES.forEach((code) => {
    const opt = document.createElement("option");
    opt.value = code;
    opt.textContent = t("role." + code);
    selectEl.appendChild(opt);
  });
}

function fillStateSelect(selectEl) {
  selectEl.innerHTML = "";
  STATE_CODES.forEach((code) => {
    const opt = document.createElement("option");
    opt.value = code;
    opt.textContent = t(code === "ACTIVE" ? "users.state_active" : "users.state_passive");
    selectEl.appendChild(opt);
  });
}

/* ---------- List ---------- */

async function loadUsers() {
  const { ok, status, body } = await apiRequest("/api/users");

  if (ok) {
    userState.users = body.users;
  } else if (status === 0 && typeof SAMPLE_USERS !== "undefined") {
    /* Backend not running: fall back to the sample data so the
       page stays reviewable. Changes live in memory only. */
    userState.offline = true;
    userState.users = SAMPLE_USERS.map((u) => ({
      id: u.id,
      name: u.name,
      username: u.username,
      role: u.role,
      is_active: u.active ? 1 : 0,
    }));
  } else {
    userState.users = [];
  }
  renderUsersTable();
}

function renderUsersTable() {
  const tbody = document.getElementById("users-tbody");
  tbody.innerHTML = "";

  userState.users.forEach((user) => {
    const tr = document.createElement("tr");
    if (user.is_active !== 1) {
      tr.className = "row-hidden"; /* passive users are muted */
    }

    [user.name, user.username, t("role." + user.role)].forEach((value) => {
      const td = document.createElement("td");
      td.textContent = value;
      tr.appendChild(td);
    });

    const actionsTd = document.createElement("td");
    const wrap = document.createElement("div");
    wrap.className = "cell-actions";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.textContent = t("common.edit");
    editBtn.addEventListener("click", () => openEditModal(user.id));

    wrap.appendChild(editBtn);
    actionsTd.appendChild(wrap);
    tr.appendChild(actionsTd);

    tbody.appendChild(tr);
  });
}

/* ---------- Add ---------- */

function openAddModal() {
  fillRoleSelect(document.getElementById("add-role"));
  ["add-name", "add-username", "add-password"].forEach((id) => {
    document.getElementById(id).value = "";
  });
  showModalError("add-error", null);
  openModal("modal-add");
}

async function applyAdd() {
  const name = document.getElementById("add-name").value.trim();
  const username = document.getElementById("add-username").value.trim();
  const password = document.getElementById("add-password").value;
  const role = document.getElementById("add-role").value;

  if (name === "" || username === "" || password === "" || !role) return;

  if (userState.offline) {
    userState.users.push({
      id: Math.max(0, ...userState.users.map((u) => u.id)) + 1,
      name, username, role, is_active: 1,
    });
    closeModal("modal-add");
    renderUsersTable();
    return;
  }

  const { ok, body } = await apiRequest("/api/users", {
    method: "POST",
    body: JSON.stringify({ name, username, password, role }),
  });

  if (!ok) {
    showModalError("add-error", errorKeyFor(body));
    return;
  }

  closeModal("modal-add");
  loadUsers();
}

/* ---------- Edit ---------- */

function openEditModal(id) {
  const user = userState.users.find((u) => u.id === id);
  if (!user) return;
  userState.editingId = id;

  fillRoleSelect(document.getElementById("edit-role"));
  fillStateSelect(document.getElementById("edit-state"));

  document.getElementById("edit-name").value = user.name;
  document.getElementById("edit-username").value = user.username;
  document.getElementById("edit-password").value = ""; /* empty = unchanged */
  document.getElementById("edit-role").value = user.role;
  document.getElementById("edit-state").value = user.is_active === 1 ? "ACTIVE" : "PASSIVE";
  showModalError("edit-error", null);

  /* The admin cannot delete their own account. In static review the
     fallback user has no real id, so the name is compared as well. */
  const isSelf = userState.me &&
    (user.id === userState.me.id || (userState.offline && user.username === userState.me.username));
  document.getElementById("edit-delete").style.display = isSelf ? "none" : "";

  openModal("modal-edit");
}

async function applyEdit() {
  const user = userState.users.find((u) => u.id === userState.editingId);
  if (!user) return;

  const name = document.getElementById("edit-name").value.trim();
  const username = document.getElementById("edit-username").value.trim();
  const role = document.getElementById("edit-role").value;
  const state = document.getElementById("edit-state").value;
  const password = document.getElementById("edit-password").value;

  if (name === "" || username === "" || !role || !state) return;

  if (userState.offline) {
    Object.assign(user, { name, username, role, is_active: state === "ACTIVE" ? 1 : 0 });
    userState.editingId = null;
    closeModal("modal-edit");
    renderUsersTable();
    return;
  }

  const payload = { name, username, role, is_active: state === "ACTIVE" };
  if (password !== "") payload.password = password;

  const { ok, body } = await apiRequest("/api/users/" + user.id, {
    method: "PUT",
    body: JSON.stringify(payload),
  });

  if (!ok) {
    showModalError("edit-error", errorKeyFor(body));
    return;
  }

  userState.editingId = null;
  closeModal("modal-edit");
  loadUsers();
}

/* ---------- Delete (confirmation required) ---------- */

function requestDelete() {
  userState.deletingId = userState.editingId;
  closeModal("modal-edit");
  openModal("modal-delete");
}

async function applyDelete() {
  if (userState.deletingId) {
    if (userState.offline) {
      userState.users = userState.users.filter((u) => u.id !== userState.deletingId);
    } else {
      await apiRequest("/api/users/" + userState.deletingId, { method: "DELETE" });
    }
  }
  userState.deletingId = null;
  userState.editingId = null;
  closeModal("modal-delete");
  userState.offline ? renderUsersTable() : loadUsers();
}

/* ---------- Init ---------- */

async function initUsersPage() {
  const me = await getCurrentUser();
  if (!isAdmin(me)) {
    window.location.href = "anasayfa.html";
    return;
  }
  userState.me = me;

  await loadUsers();

  document.getElementById("btn-add").addEventListener("click", openAddModal);
  document.getElementById("add-apply").addEventListener("click", applyAdd);
  document.getElementById("add-cancel").addEventListener("click", () => closeModal("modal-add"));

  document.getElementById("edit-apply").addEventListener("click", applyEdit);
  document.getElementById("edit-cancel").addEventListener("click", () => closeModal("modal-edit"));
  document.getElementById("edit-delete").addEventListener("click", requestDelete);

  document.getElementById("delete-apply").addEventListener("click", applyDelete);
  document.getElementById("delete-cancel").addEventListener("click", () => closeModal("modal-delete"));
}

document.addEventListener("DOMContentLoaded", initUsersPage);
