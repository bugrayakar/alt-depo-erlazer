/*
 * Is Paneli - v0.5
 * Light/dark theme switching.
 * Preference is kept in localStorage when available; falls back to the
 * operating system preference on first visit.
 */

"use strict";

const THEME_STORAGE_KEY = "is-paneli-theme";
const THEME_LIGHT = "light";
const THEME_DARK = "dark";

function readStoredTheme() {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY);
  } catch (err) {
    return null;
  }
}

function storeTheme(theme) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch (err) {
    /* Storage unavailable: theme still works for the current page view. */
  }
}

function systemTheme() {
  if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return THEME_DARK;
  }
  return THEME_LIGHT;
}

function currentTheme() {
  return document.documentElement.getAttribute("data-theme") === THEME_DARK
    ? THEME_DARK
    : THEME_LIGHT;
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  updateToggleLabel();
}

function updateToggleLabel() {
  const toggle = document.querySelector(".theme-toggle");
  if (!toggle) {
    return;
  }
  const key =
    currentTheme() === THEME_DARK ? "theme.switch_to_light" : "theme.switch_to_dark";
  toggle.textContent = t(key);
}

function initTheme() {
  applyTheme(readStoredTheme() || systemTheme());

  const toggle = document.querySelector(".theme-toggle");
  if (toggle) {
    toggle.addEventListener("click", () => {
      const next = currentTheme() === THEME_DARK ? THEME_LIGHT : THEME_DARK;
      applyTheme(next);
      storeTheme(next);
    });
  }
}

document.addEventListener("DOMContentLoaded", initTheme);
