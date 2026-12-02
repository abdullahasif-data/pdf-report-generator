'use strict';

// Aggregation queries: 200 rows in, four small sections out.

const SQL = {
  totals: `
    SELECT COUNT(*)                         AS totalOrders,
           ROUND(COALESCE(SUM(amount), 0), 2) AS totalRevenue
    FROM orders`,

  topProducts: `
    SELECT product,
           COUNT(*)              AS orders,
           ROUND(SUM(amount), 2) AS revenue
    FROM orders
    GROUP BY product
    ORDER BY revenue DESC
    LIMIT 5`,

  ordersPerDay: `
    SELECT created_at AS day,
           COUNT(*)   AS orders
    FROM orders
    WHERE created_at >= ?
    GROUP BY created_at
    ORDER BY created_at`,

  allOrders: `
    SELECT id, customer, product, amount, created_at
    FROM orders
    ORDER BY created_at DESC, id DESC`,
};

const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10); // UTC YYYY-MM-DD

/** The last `n` UTC days, oldest first, e.g. ['2026-11-26', ..., '2026-12-02']. */
function lastDays(n) {
  const now = Date.now();
  const days = [];
  for (let i = n - 1; i >= 0; i--) days.push(isoDay(now - i * DAY_MS));
  return days;
}

/** Returns a single object with the four report sections. */
function getReportData(db) {
  const totals = db.prepare(SQL.totals).get();

  const topProducts = db.prepare(SQL.topProducts).all().map((r) => ({ ...r }));

  // Orders per day for the last 7 days; days with no orders show as 0.
  const days = lastDays(7);
  const counts = new Map(
    db.prepare(SQL.ordersPerDay).all(days[0]).map((r) => [r.day, r.orders])
  );
  const ordersPerDay = days.map((day) => ({ day, orders: counts.get(day) || 0 }));

  return {
    totalOrders: totals.totalOrders,
    totalRevenue: totals.totalRevenue,
    topProducts,
    ordersPerDay,
  };
}

/** Every order (the long table at the bottom of the PDF). */
function getAllOrders(db) {
  return db.prepare(SQL.allOrders).all().map((r) => ({ ...r }));
}

module.exports = { getReportData, getAllOrders, SQL };
