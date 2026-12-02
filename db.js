'use strict';

const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'report.db');

/** Open report.db (created on first use) and make sure the tables exist. */
function openDb() {
  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id         INTEGER PRIMARY KEY,
      customer   TEXT    NOT NULL,
      product    TEXT    NOT NULL,
      amount     REAL    NOT NULL,
      created_at TEXT    NOT NULL  -- ISO date, YYYY-MM-DD (UTC)
    );

    CREATE TABLE IF NOT EXISTS reports (
      id         INTEGER PRIMARY KEY,
      path       TEXT NOT NULL,   -- relative path of the PDF on disk, e.g. reports/3.pdf
      created_at TEXT NOT NULL    -- ISO timestamp (UTC)
    );
  `);
  return db;
}

module.exports = { openDb, DB_PATH };
