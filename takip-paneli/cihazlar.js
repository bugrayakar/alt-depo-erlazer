/*
 * Is Paneli - v0.5
 * Narrow-screen gate (spec change 6.x).
 *
 * - The device class is decided purely by window width: below the
 *   threshold -> phone/narrow, at or above -> desktop.
 * - Desktop behavior is untouched.
 * - On narrow windows a full-screen maintenance notice covers the app;
 *   the user stays on it and cannot use the site. The notice text comes
 *   from the central dictionary.
 * - The project stays mobile-ready: enabling mobile later only means
 *   removing this gate (and adding narrow-width styles); nothing else
 *   depends on it.
 */

"use strict";

/* Threshold in CSS pixels: below this the window counts as a phone. */
const DESKTOP_MIN_WIDTH = 768;

function buildDeviceBlock() {
  const wrap = document.createElement("div");
  wrap.className = "device-block";
  wrap.id = "device-block";

  const img = document.createElement("img");
  img.className = "logo";
  img.src = "logo.svg";
  img.alt = "";

  const title = document.createElement("h1");
  title.textContent = t("app.title");

  const message = document.createElement("p");
  message.textContent = t("device.maintenance");

  wrap.append(img, title, message);
  return wrap;
}

function applyDeviceGate() {
  const existing = document.getElementById("device-block");
  const isNarrow = window.innerWidth < DESKTOP_MIN_WIDTH;

  if (isNarrow && !existing) {
    document.body.appendChild(buildDeviceBlock());
  } else if (!isNarrow && existing) {
    existing.remove();
  }
}

document.addEventListener("DOMContentLoaded", () => {
  applyDeviceGate();
  window.addEventListener("resize", applyDeviceGate);
});
