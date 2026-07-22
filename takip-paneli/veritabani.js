/*
 * Is Paneli - v0.5
 * SQLite access. Opens the database, applies the idempotent schema and
 * exports a shared connection.
 */

"use strict";

const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const config = require("./ayarlar");

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

const db = new Database(config.dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

const schema = fs.readFileSync(path.join(__dirname, "sema.sql"), "utf8");
db.exec(schema);

module.exports = db;
