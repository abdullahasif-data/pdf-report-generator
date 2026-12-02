'use strict';

// Seed script: fills report.db with ~200 invented orders.
// It starts by deleting every row, so running it twice still leaves exactly 200.

const { openDb } = require('./db');

const ORDER_COUNT = 200;
const PRODUCTS = ['Laptop Stand', 'Wireless Mouse', 'Mechanical Keyboard', 'USB-C Hub', 'Desk Lamp', 'Webcam'];
const CUSTOMERS = [
  'Ayesha Khan', 'Bilal Ahmed', 'Carla Gomez', 'Daniel Lee', 'Elena Petrova',
  'Farhan Ali', 'Grace Miller', 'Hamza Sheikh', 'Imran Qureshi', 'Julia Roberts',
  'Kamran Butt', 'Laila Noor', 'Marco Rossi', 'Nadia Hussain', 'Omar Farooq',
];

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const randomAmount = () => Math.round((5 + Math.random() * 195) * 100) / 100; // 5.00 - 200.00

// Random date within the last 30 days (today included), as UTC YYYY-MM-DD.
function randomDate() {
  const daysAgo = Math.floor(Math.random() * 30); // 0..29
  const d = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

function seed(db) {
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM orders');
    const insert = db.prepare(
      'INSERT INTO orders (customer, product, amount, created_at) VALUES (?, ?, ?, ?)'
    );
    for (let i = 0; i < ORDER_COUNT; i++) {
      insert.run(pick(CUSTOMERS), pick(PRODUCTS), randomAmount(), randomDate());
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return db.prepare('SELECT COUNT(*) AS n FROM orders').get().n;
}

if (require.main === module) {
  const db = openDb();
  const n = seed(db);
  console.log(`Seeded report.db: SELECT COUNT(*) FROM orders -> ${n}`);
  db.close();
}

module.exports = { seed };
