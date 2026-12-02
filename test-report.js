'use strict';

// Stage 2 checkpoint: print the full report object as JSON and sanity-check the numbers.

const { openDb } = require('./db');
const { getReportData } = require('./report');

const db = openDb();
const data = getReportData(db);
console.log(JSON.stringify(data, null, 2));

// Sanity checks: if one of these fails, the bug is in the query, not the data.
const top = data.topProducts;
const topSum = top.reduce((s, p) => s + p.revenue, 0);
const ok =
  top.length > 0 &&
  top.length <= 5 &&
  top.every((p) => p.revenue <= data.totalRevenue) &&
  topSum <= data.totalRevenue + 0.01 &&
  top.every((p, i) => i === 0 || top[i - 1].revenue >= p.revenue) &&
  data.ordersPerDay.length === 7 &&
  data.ordersPerDay.reduce((s, d) => s + d.orders, 0) <= data.totalOrders;

console.error(ok ? '\nSANITY CHECKS PASSED' : '\nSANITY CHECKS FAILED');
db.close();
process.exit(ok ? 0 : 1);
