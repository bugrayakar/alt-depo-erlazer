/*
 * Is Paneli - v0.5
 * Creates the database file and applies the schema, then prints the
 * resulting tables. Safe to run repeatedly.
 */

"use strict";

const db = require("./veritabani");
const config = require("./ayarlar");

const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .all()
  .map((row) => row.name);

console.log("Database:", config.dbPath);
console.log("Tables:", tables.join(", "));
