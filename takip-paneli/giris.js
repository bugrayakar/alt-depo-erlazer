/*
 * Is Paneli - v0.5
 * Login screen behavior:
 * - Empty-field validation with the "required_field" dictionary message.
 * - Caps Lock notice under the password field, visible only while on.
 * - Submits to POST /api/login; canonical error codes from the API are
 *   resolved to Turkish through the dictionary.
 * - 2FA: if the server ever answers TOTP_REQUIRED (only possible when
 *   the central flag is on), a code field is created dynamically. While
 *   the flag is off, no 2FA element ever exists in the DOM.
 * - No password reset feature (by specification).
 */

"use strict";

const LOGIN_ERROR_KEYS = {
  INVALID_CREDENTIALS: "login.error_invalid",
  MISSING_FIELDS: "login.error_invalid",
  ACCOUNT_PASSIVE: "login.error_passive",
  THROTTLED: "login.error_throttled",
  TOTP_INVALID: "login.error_totp",
};

function setFieldError(fieldEl, hasError) {
  fieldEl.classList.toggle("has-error", hasError);
}

function validateField(inputEl) {
  const fieldEl = inputEl.closest(".form-field");
  const isEmpty = inputEl.value.trim() === "";
  setFieldError(fieldEl, isEmpty);
  return !isEmpty;
}

function showLoginError(key) {
  const el = document.getElementById("login-error");
  if (!key) {
    el.classList.remove("visible");
    el.textContent = "";
    return;
  }
  el.textContent = t(key);
  el.classList.add("visible");
}

function initCapsLockWarning(passwordInput, warningEl) {
  const update = (event) => {
    if (typeof event.getModifierState !== "function") return;
    warningEl.classList.toggle("visible", event.getModifierState("CapsLock"));
  };
  passwordInput.addEventListener("keydown", update);
  passwordInput.addEventListener("keyup", update);
  passwordInput.addEventListener("blur", () => warningEl.classList.remove("visible"));
}

/* Created only if the server requires it - i.e. only when the central
   2FA flag is enabled on the backend. */
function ensureTotpField(form) {
  let input = document.getElementById("totp");
  if (input) return input;

  const field = document.createElement("div");
  field.className = "form-field";

  const label = document.createElement("label");
  label.setAttribute("for", "totp");
  label.textContent = t("login.totp_code");

  input = document.createElement("input");
  input.type = "text";
  input.id = "totp";
  input.autocomplete = "one-time-code";
  input.inputMode = "numeric";

  field.append(label, input);
  form.insertBefore(field, document.getElementById("login-error"));
  input.focus();
  return input;
}

async function submitLogin(form, usernameInput, passwordInput) {
  const totpInput = document.getElementById("totp");
  const payload = {
    username: usernameInput.value.trim(),
    password: passwordInput.value,
  };
  if (totpInput && totpInput.value.trim() !== "") {
    payload.totp = totpInput.value.trim();
  }

  let response;
  try {
    response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    showLoginError("login.error_server");
    return;
  }

  if (response.ok) {
    window.location.href = "anasayfa.html";
    return;
  }

  let body = {};
  try {
    body = await response.json();
  } catch (err) {
    /* fall through to the generic message */
  }

  if (body.error === "TOTP_REQUIRED") {
    showLoginError(null);
    ensureTotpField(form);
    return;
  }

  showLoginError(LOGIN_ERROR_KEYS[body.error] || "login.error_server");
}

function initLogin() {
  const form = document.getElementById("login-form");
  const usernameInput = document.getElementById("username");
  const passwordInput = document.getElementById("password");
  const capsWarning = document.getElementById("caps-warning");

  initCapsLockWarning(passwordInput, capsWarning);

  [usernameInput, passwordInput].forEach((inputEl) => {
    inputEl.addEventListener("input", () => {
      if (inputEl.value.trim() !== "") {
        setFieldError(inputEl.closest(".form-field"), false);
      }
      showLoginError(null);
    });
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    const usernameValid = validateField(usernameInput);
    const passwordValid = validateField(passwordInput);
    if (!usernameValid || !passwordValid) return;

    submitLogin(form, usernameInput, passwordInput);
  });
}

document.addEventListener("DOMContentLoaded", initLogin);
