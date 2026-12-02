'use strict';

// Stage 3 checkpoint: render reports/test.pdf from the real data.

const path = require('node:path');
const { openDb } = require('./db');
const { getReportData, getAllOrders } = require('./report');
const { buildHtml, renderPdf } = require('./render');

(async () => {
  const db = openDb();
  const html = buildHtml(getReportData(db), getAllOrders(db));
  db.close();
  const out = await renderPdf(html, path.join(__dirname, 'reports', 'test.pdf'));
  console.log('Wrote', out);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
