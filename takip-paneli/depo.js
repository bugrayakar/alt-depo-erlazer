/*
 * Is Paneli - v0.5
 * Local file storage.
 *
 * Isolation principles:
 * - Files live under FILES_DIR (default: a "files" directory next to
 *   the SQLite database). Nothing
 *   under it is ever served statically; download goes through the
 *   session-protected API only.
 * - Clients never supply paths. Keys are generated here, stored in the
 *   database, and re-validated against the storage root on every read
 *   (path traversal is structurally impossible).
 * - Uploads are append-only: a new upload never replaces or removes an
 *   earlier one, and same-named uploads cannot collide because every
 *   key gets a unique timestamp+random prefix. Files are removed from
 *   disk ONLY together with their parent record (owner's rule).
 * - Uploads are memory-buffered and written atomically (tmp + rename).
 */

"use strict";

const fs = require("fs");
const path = require("path");
const config = require("./ayarlar");

function rootDir() {
  return config.filesDir;
}

/* Keys: {prefix}/{recordId}/{timestamp}-{random}-{sanitized name}.
   The unique prefix guarantees that files sharing the same original
   name never collide on disk. */
function buildKey(prefix, recordId, originalName) {
  const safe = String(originalName)
    .replace(/\\/g, "/")
    .split("/")
    .pop()
    .replace(/[^\w.çğıöşüÇĞİÖŞÜ-]+/g, "_")
    .replace(/^\.+/, "_") /* no dot-leading names */
    .slice(-120);
  const unique = Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  return prefix + "/" + recordId + "/" + unique + "-" + safe;
}

/* Resolves a stored key to an absolute path, guaranteed to stay inside
   the storage root. */
function resolveKey(key) {
  const abs = path.resolve(rootDir(), key);
  const root = path.resolve(rootDir()) + path.sep;
  if (!abs.startsWith(root)) {
    throw new Error("invalid storage key");
  }
  return abs;
}

async function putFile(key, buffer) {
  const abs = resolveKey(key);
  await fs.promises.mkdir(path.dirname(abs), { recursive: true });
  const tmp = abs + ".tmp";
  await fs.promises.writeFile(tmp, buffer);
  await fs.promises.rename(tmp, abs);
}

/* Returns { stream, contentLength } */
function getFile(key) {
  const abs = resolveKey(key);
  const stat = fs.statSync(abs);
  return { stream: fs.createReadStream(abs), contentLength: stat.size };
}

/* Used only when the parent record itself is deleted. Best-effort;
   also removes the record directory when it becomes empty. */
async function deleteFile(key) {
  if (!key) return;
  try {
    const abs = resolveKey(key);
    await fs.promises.unlink(abs);
    await fs.promises.rmdir(path.dirname(abs)).catch(() => {});
  } catch (err) {
    if (err.code !== "ENOENT") {
      console.error("[storage] delete failed:", key, err.message);
    }
  }
}

module.exports = { buildKey, putFile, getFile, deleteFile };
