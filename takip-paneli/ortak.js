/*
 * Is Paneli - v0.5
 * Shared page helpers (modals, selects, timestamps).
 */

"use strict";

function openModal(id) {
  document.getElementById(id).classList.add("open");
}

function closeModal(id) {
  document.getElementById(id).classList.remove("open");
}

function fillSelect(selectEl, values, includeAll) {
  selectEl.innerHTML = "";
  if (includeAll) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = t("common.all");
    selectEl.appendChild(opt);
  }
  values.forEach((value) => {
    const opt = document.createElement("option");
    opt.value = String(value);
    opt.textContent = String(value);
    selectEl.appendChild(opt);
  });
}

/* "dd.mm.yyyy hh:mm" for movement logs */
function nowStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return (
    pad(d.getDate()) + "." + pad(d.getMonth() + 1) + "." + d.getFullYear() +
    " " + pad(d.getHours()) + ":" + pad(d.getMinutes())
  );
}

/* Parse "dd.mm.yyyy" (with optional time) into a Date for comparisons. */
function parseTrDate(text) {
  const [datePart] = String(text).split(" ");
  const [day, month, year] = datePart.split(".").map((p) => parseInt(p, 10));
  return new Date(year, month - 1, day);
}

/* Sign-out: necessary companion of session auth (noted addition). */
function initLogout() {
  const btn = document.querySelector(".logout-btn");
  if (!btn) return;
  btn.addEventListener("click", async () => {
    try {
      await fetch("/api/logout", { method: "POST" });
    } catch (err) {
      /* Even if the request fails, fall back to the sign-in page. */
    }
    window.location.href = "giris.html";
  });
}

document.addEventListener("DOMContentLoaded", initLogout);

/* ---------- Current user & role-based visibility ---------- */

let currentUserPromise = null;

/* Fetches /api/me once per page. Falls back to the sample CURRENT_USER
   when the page is opened without the backend (static review). */
function getCurrentUser() {
  if (!currentUserPromise) {
    currentUserPromise = fetch("/api/me")
      .then((r) => (r.ok ? r.json() : { user: null }))
      .then((body) => body.user)
      .catch(() =>
        typeof CURRENT_USER !== "undefined"
          ? { id: 0, name: CURRENT_USER.name, username: CURRENT_USER.username, role: CURRENT_USER.role }
          : null
      );
  }
  return currentUserPromise;
}

function isAdmin(user) {
  return Boolean(user && user.role === "ADMIN");
}

/* Hides every element whose data-role does not match the user's role.
   Used for static admin-only controls (nav link, print buttons, ...). */
function applyRoleVisibility(user) {
  document.querySelectorAll("[data-role]").forEach((el) => {
    if (!user || el.getAttribute("data-role") !== user.role) {
      el.style.display = "none";
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  getCurrentUser().then(applyRoleVisibility);
});

/* ---------- Shared API helper ---------- */

/* Fetch wrapper: network failures return { ok:false, status:0 } so
   pages can fall back to sample data for static review. */
async function apiRequest(path, options) {
  let response;
  try {
    response = await fetch(path, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
  } catch (err) {
    return { ok: false, status: 0, body: {} };
  }
  let body = {};
  try {
    body = await response.json();
  } catch (err) {
    /* non-JSON body */
  }
  return { ok: response.ok, status: response.status, body };
}

/* SQLite timestamps are UTC "YYYY-MM-DD HH:MM:SS"; render them as
   local "dd.mm.yyyy hh:mm". Already-formatted values pass through. */
function formatDbDate(text) {
  if (!text || text.includes(".")) return text || "";
  const d = new Date(text.replace(" ", "T") + "Z");
  if (isNaN(d.getTime())) return text;
  const pad = (n) => String(n).padStart(2, "0");
  return (
    pad(d.getDate()) + "." + pad(d.getMonth() + 1) + "." + d.getFullYear() +
    " " + pad(d.getHours()) + ":" + pad(d.getMinutes())
  );
}
