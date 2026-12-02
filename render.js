'use strict';

// Render: report object -> HTML page -> PDF (headless Chromium via Playwright).

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const esc = (v) =>
  String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Builds the full HTML document (a template string with the numbers poured in). */
function buildHtml(data, orders, today = new Date().toISOString().slice(0, 10)) {
  const topRows = data.topProducts
    .map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.product)}</td><td class="num">${p.orders}</td><td class="num">${money(p.revenue)}</td></tr>`)
    .join('');
  const dayRows = data.ordersPerDay
    .map((d) => `<tr><td>${esc(d.day)}</td><td class="num">${d.orders}</td></tr>`)
    .join('');
  const orderRows = orders
    .map((o) => `<tr><td class="num">${o.id}</td><td>${esc(o.created_at)}</td><td>${esc(o.customer)}</td><td>${esc(o.product)}</td><td class="num">${money(o.amount)}</td></tr>`)
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Sales report ${esc(today)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: "Helvetica Neue", Arial, sans-serif; color: #1f2937; font-size: 11pt; margin: 0; }
  header { border-bottom: 3px solid #0f766e; padding-bottom: 8px; margin-bottom: 18px; }
  h1 { margin: 0; font-size: 24pt; color: #0f766e; }
  .date { color: #6b7280; margin-top: 4px; }
  h2 { font-size: 14pt; margin: 22px 0 8px; color: #115e59; break-after: avoid; }
  .totals { display: flex; gap: 16px; margin: 12px 0; }
  .card { flex: 1; background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 6px; padding: 12px 16px; }
  .card .label { font-size: 9pt; text-transform: uppercase; letter-spacing: .05em; color: #6b7280; }
  .card .value { font-size: 20pt; font-weight: 700; color: #0f766e; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 5px 8px; border-bottom: 1px solid #e5e7eb; font-size: 10pt; }
  th { background: #0f766e; color: #fff; font-weight: 600; }
  td.num, th.num { text-align: right; }
  /* Print CSS: repeat the header on every page and never slice a row in half. */
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  .long { break-before: page; }
</style>
</head>
<body>
<header>
  <h1>Sales report</h1>
  <div class="date">Generated on ${esc(today)}</div>
</header>

<div class="totals">
  <div class="card"><div class="label">Total orders</div><div class="value">${data.totalOrders}</div></div>
  <div class="card"><div class="label">Total revenue</div><div class="value">${money(data.totalRevenue)}</div></div>
</div>

<h2>Top 5 products by revenue</h2>
<table>
  <thead><tr><th>#</th><th>Product</th><th class="num">Orders</th><th class="num">Revenue</th></tr></thead>
  <tbody>${topRows}</tbody>
</table>

<h2>Orders per day (last 7 days)</h2>
<table>
  <thead><tr><th>Day</th><th class="num">Orders</th></tr></thead>
  <tbody>${dayRows}</tbody>
</table>

<div class="long">
  <h2>All orders (${orders.length})</h2>
  <table>
    <thead><tr><th class="num">ID</th><th>Date</th><th>Customer</th><th>Product</th><th class="num">Amount</th></tr></thead>
    <tbody>${orderRows}</tbody>
  </table>
</div>
</body>
</html>`;
}

/** Prints `html` to a PDF file at `outPath` using headless Chromium. */
async function renderPdf(html, outPath) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.pdf({
      path: outPath,
      format: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="width:100%;font-size:8px;color:#6b7280;text-align:center;font-family:Arial,sans-serif;">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
      margin: { top: '18mm', bottom: '18mm', left: '15mm', right: '15mm' },
    });
  } finally {
    await browser.close();
  }
  return outPath;
}

module.exports = { buildHtml, renderPdf };
