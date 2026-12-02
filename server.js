'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { openDb } = require('./db');
const { getReportData, getAllOrders } = require('./report');
const { buildHtml, renderPdf } = require('./render');

const PORT = Number(process.env.PORT) || 3000;
// Where PDFs live on disk (artifacts). The database only stores their paths.
const REPORTS_DIR = process.env.REPORTS_DIR || path.join(__dirname, 'reports');

const db = openDb();

// ---------- helpers ----------

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

/** Reads the request body as JSON. Empty body -> {}. Invalid JSON -> throws. */
function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('error', reject);
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) return resolve({});
      try {
        const parsed = JSON.parse(text);
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { status: 400 }));
      }
    });
  });
}

const fileLink = (id) => `/reports/${id}/file`;
const toRecord = (row) => ({ id: row.id, path: row.path, created_at: row.created_at, file: fileLink(row.id) });
const getReport = (id) => db.prepare('SELECT id, path, created_at FROM reports WHERE id = ?').get(id);

/** Most recent report generated today (UTC), or undefined. */
const getTodaysReport = () =>
  db
    .prepare("SELECT id, path, created_at FROM reports WHERE date(created_at) = date('now') AND path != '' ORDER BY id DESC LIMIT 1")
    .get();

// Runs jobs strictly one after another (a tiny in-process queue).
let queue = Promise.resolve();
function serialize(job) {
  const run = queue.then(job);
  queue = run.catch(() => {}); // a failed job must not block the ones behind it
  return run;
}

// ---------- the pipeline: query -> render -> store ----------

async function generateReport() {
  const data = getReportData(db); //            Query
  const html = buildHtml(data, getAllOrders(db)); // Render (HTML)

  // Store: reserve the id first (the file is named after it), then write the PDF.
  const createdAt = new Date().toISOString();
  const { lastInsertRowid } = db
    .prepare('INSERT INTO reports (path, created_at) VALUES (?, ?)')
    .run('', createdAt);
  const id = Number(lastInsertRowid);
  const relPath = `reports/${id}.pdf`;

  try {
    await renderPdf(html, path.join(REPORTS_DIR, `${id}.pdf`)); // Render (PDF)
    db.prepare('UPDATE reports SET path = ? WHERE id = ?').run(relPath, id);
  } catch (err) {
    db.prepare('DELETE FROM reports WHERE id = ?').run(id); // don't leave a half-made record
    throw err;
  }
  return getReport(id);
}

// ---------- routes ----------

async function handle(req, res) {
  const { pathname } = new URL(req.url, 'http://localhost');
  const method = req.method;

  if (method === 'GET' && pathname === '/health') {
    return sendJson(res, 200, { status: 'ok' });
  }

  if (method === 'POST' && pathname === '/reports') {
    const body = await readJson(req); // body is optional; validates JSON if present
    const force = body.force === true;

    // Idempotency: one report per (UTC) day unless { "force": true }.
    // Requests are queued one at a time, so a second POST that arrives while the first
    // is still rendering waits, then sees the finished report and reuses it.
    const { row, created } = await serialize(async () => {
      if (!force) {
        const existing = getTodaysReport();
        if (existing) return { row: existing, created: false };
      }
      return { row: await generateReport(), created: true };
    });
    return sendJson(res, created ? 201 : 200, { id: row.id, file: fileLink(row.id) });
  }

  const m = pathname.match(/^\/reports\/(\d+)(\/file)?$/);
  if (method === 'GET' && m) {
    const row = getReport(Number(m[1]));
    if (!row) return sendJson(res, 404, { error: 'Report not found' });

    if (!m[2]) return sendJson(res, 200, toRecord(row));

    // Serve the PDF from disk: only this endpoint moves the megabytes.
    const abs = path.join(REPORTS_DIR, path.basename(row.path));
    let stat;
    try {
      stat = fs.statSync(abs);
    } catch {
      return sendJson(res, 404, { error: 'Report file is missing on disk' });
    }
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Length': stat.size,
      'Content-Disposition': `inline; filename="report-${row.id}.pdf"`,
    });
    return fs.createReadStream(abs).pipe(res);
  }

  return sendJson(res, 404, { error: 'Not found' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    if (!err.status) console.error(err);
    if (res.headersSent) return res.end();
    sendJson(res, err.status || 500, { error: err.status ? err.message : 'Internal server error' });
  });
});

if (require.main === module) {
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  server.listen(PORT, () => console.log(`Server listening on http://localhost:${PORT}`));
}

module.exports = { server };
