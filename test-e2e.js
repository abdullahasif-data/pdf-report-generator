'use strict';

// End-to-end test: seed (twice) -> start server -> POST -> download -> double-click -> force.
// Uses a temporary database and reports folder, so it never touches your real data.
// Run with:  npm test

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'report-test-'));
const PORT = 3100 + Math.floor(Math.random() * 500);
const env = {
  ...process.env,
  DB_PATH: path.join(tmp, 'report.db'),
  REPORTS_DIR: path.join(tmp, 'reports'),
  PORT: String(PORT),
  NODE_NO_WARNINGS: '1',
};
const BASE = `http://localhost:${PORT}`;
const pdfFiles = () => (fs.existsSync(env.REPORTS_DIR) ? fs.readdirSync(env.REPORTS_DIR).filter((f) => f.endsWith('.pdf')) : []);
const post = (body) =>
  fetch(`${BASE}/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });

let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}

(async () => {
  let server;
  try {
    console.log('Stage 1: seed twice');
    for (let i = 0; i < 2; i++) {
      const r = spawnSync(process.execPath, [path.join(__dirname, 'seed.js')], { env, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
    }
    await check('seeding twice leaves exactly 200 orders', () => {
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(env.DB_PATH);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 200);
      db.close();
    });

    server = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env, stdio: 'inherit' });
    for (let i = 0; ; i++) {
      try {
        if ((await fetch(`${BASE}/health`)).ok) break;
      } catch {}
      if (i > 50) throw new Error('server did not start');
      await new Promise((r) => setTimeout(r, 100));
    }

    console.log('Stages 0 & 4: health, generate, serve');
    await check('GET /health -> 200 {status: ok}', async () => {
      const r = await fetch(`${BASE}/health`);
      assert.equal(r.status, 200);
      assert.deepEqual(await r.json(), { status: 'ok' });
    });

    // Stage 5: two rapid POSTs at the same time
    console.log('Stage 5: double-click');
    const [a, b] = await Promise.all([post(), post()]);
    const [ja, jb] = [await a.json(), await b.json()];
    await check('two rapid POSTs return the same id', () => assert.equal(ja.id, jb.id));
    await check('statuses are one 201 and one 200', () => assert.deepEqual([a.status, b.status].sort(), [200, 201]));
    await check('exactly one PDF on disk', () => assert.equal(pdfFiles().length, 1));
    await check('a third POST later is still the same id (200)', async () => {
      const c = await post();
      assert.equal(c.status, 200);
      assert.equal((await c.json()).id, ja.id);
    });
    await check('response carries a link, not bytes', () => assert.equal(ja.file, `/reports/${ja.id}/file`));

    await check('GET /reports/:id returns the record', async () => {
      const r = await fetch(`${BASE}/reports/${ja.id}`);
      assert.equal(r.status, 200);
      const j = await r.json();
      assert.equal(j.id, ja.id);
      assert.equal(j.file, ja.file);
      assert.ok(j.created_at && j.path);
    });
    await check('unknown id -> 404 (record and file)', async () => {
      assert.equal((await fetch(`${BASE}/reports/99999`)).status, 404);
      assert.equal((await fetch(`${BASE}/reports/99999/file`)).status, 404);
    });
    await check('file downloads as a real, multi-page PDF', async () => {
      const r = await fetch(`${BASE}${ja.file}`);
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('content-type'), 'application/pdf');
      const buf = Buffer.from(await r.arrayBuffer());
      assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
      const pages = (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
      assert.ok(pages >= 2, `expected >= 2 pages, got ${pages}`);
    });

    await check('force:true makes a new report with a new id', async () => {
      const r = await post({ force: true });
      assert.equal(r.status, 201);
      const j = await r.json();
      assert.notEqual(j.id, ja.id);
      assert.equal(pdfFiles().length, 2);
    });

    await check('invalid JSON -> 400', async () => {
      const r = await fetch(`${BASE}/reports`, { method: 'POST', body: '{nope' });
      assert.equal(r.status, 400);
    });

    console.log(`\nALL ${passed} CHECKS PASSED`);
  } catch (err) {
    console.error('\nTEST FAILED:', err.message);
    process.exitCode = 1;
  } finally {
    if (server) server.kill();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})();
