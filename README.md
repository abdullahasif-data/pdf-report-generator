# PDF Report Generator

**FlyRank Internship · Backend Track · Week 4 · Assignment A8** — by **Abdullah Asif**

A small backend that queries data with SQL, renders it into a real multi-page PDF report, and lets the API generate the file and hand it out **by link** (store and link — the JSON responses never carry the file's bytes).

```
Query (SQLite aggregation)  →  Render (HTML → PDF, Playwright)  →  Store (disk + path in DB)  →  Serve (download by link)
```

- **Lane:** JavaScript (Node.js ≥ 22.13). Built-in `node:http` server and built-in `node:sqlite` — the only npm dependency is **Playwright**.
- **Dataset:** Option A — *the little shop*: 200 seeded random orders (`id, customer, product, amount, created_at`).

## Quick start (about 2 minutes)

Requirements: Node.js **22.13 or newer** (`node -v`).

```bash
git clone <this-repo-url> && cd pdf-report-generator
npm install                      # installs Playwright
npx playwright install chromium  # one-time browser download (~1 min)

npm run seed                     # creates report.db with 200 orders (safe to run twice)
npm start                        # API on http://localhost:3000   (PORT=... to change)
```

In a second terminal:

```bash
# generate a report  → 201 + id + link
curl -i -X POST http://localhost:3000/reports

# download it as a real PDF
curl -o my-report.pdf http://localhost:3000/reports/1/file
```

Other commands:

| Command | What it does |
|---|---|
| `npm run test:report` | Stage 2 — prints the aggregation result as JSON and sanity-checks it |
| `npm run test:pdf` | Stage 3 — writes `reports/test.pdf` (7 pages, header repeats, no sliced rows) |
| `npm test` | Full end-to-end test (temp DB, 12 checks: seeding, POST, download, double-click, force, 404) |

> Node prints an "ExperimentalWarning: SQLite…" line — that is normal; `node:sqlite` is still flagged experimental in Node 22.

## API

| Method & path | Result |
|---|---|
| `GET /health` | `200 {"status":"ok"}` |
| `POST /reports` | Generates a report → **`201`** `{"id":1,"file":"/reports/1/file"}`. If one was already generated today → **`200`** with the *existing* id and link. Body `{"force": true}` skips that check. |
| `GET /reports/:id` | `200` `{id, path, created_at, file}` · unknown id → `404` |
| `GET /reports/:id/file` | `200` the PDF (`application/pdf`) streamed from disk · unknown id → `404` |

Files are written to `reports/<id>.pdf`; the `reports` table in `report.db` stores `id`, `path`, `created_at`.

## Aggregation SQL (Stage 2)

All of it lives in [`report.js`](report.js) and feeds the PDF.

```sql
-- Two totals
SELECT COUNT(*)                           AS totalOrders,
       ROUND(COALESCE(SUM(amount), 0), 2) AS totalRevenue
FROM orders;

-- Top 5 products by revenue (grouped breakdown)
SELECT product,
       COUNT(*)              AS orders,
       ROUND(SUM(amount), 2) AS revenue
FROM orders
GROUP BY product
ORDER BY revenue DESC
LIMIT 5;

-- Orders per day, last 7 days (? = the date 6 days ago; days with no orders are filled in as 0 in code)
SELECT created_at AS day,
       COUNT(*)   AS orders
FROM orders
WHERE created_at >= ?
GROUP BY created_at
ORDER BY created_at;

-- The long table at the bottom of the PDF
SELECT id, customer, product, amount, created_at
FROM orders
ORDER BY created_at DESC, id DESC;
```

## Proof: POST → download (Stage 4)

```text
$ time curl -i -X POST http://localhost:3000/reports
HTTP/1.1 201 Created
Content-Type: application/json; charset=utf-8

{"id":1,"file":"/reports/1/file"}

$ curl -o my-report.pdf http://localhost:3000/reports/1/file
$ pdfinfo my-report.pdf | grep Pages
Pages:           7
```

The downloaded file opens as a real PDF: totals, top-5 table, 7-day table, then all 200 orders. The long table crosses page breaks cleanly — `thead { display: table-header-group }` repeats the header row on every page and `tr { break-inside: avoid }` stops rows being cut in half (checked: every one of the 200 rows appears exactly once across pages 2–7).

**Page 1 of a generated PDF:**

![Page 1 of the generated PDF report](docs/report-page-1.png)

## Stage 4 — when would I move this out of the request?

Generating inside the request is fine for one user clicking one button (it takes well under a second on this small dataset, a few seconds on a slow machine), but I would move it into a background job as soon as generation can take more than a few seconds — a big table, many simultaneous users, or slow rendering — returning `202` + an id immediately and letting the client poll `GET /reports/:id` until it is `done`.

## Stage 5 — ask twice, get one (idempotency)

The check "was a report already generated today?" protects against a double-clicked **Generate report** button (or a client retry) producing two identical PDFs, two database rows and double the work; the same id and link come back instead, and generation runs one request at a time so even two *simultaneous* requests produce one file. A real-world example where a missing check costs money: a billing system that emails a customer's invoice twice (or charges a card twice) because the "send" request was retried — the workshop's "never email a customer twice" rule.

Proof (two POSTs fired at the same moment, then `force`):

```text
$ curl -si -X POST localhost:3000/reports & curl -si -X POST localhost:3000/reports
HTTP/1.1 201 Created   {"id":1,"file":"/reports/1/file"}
HTTP/1.1 200 OK        {"id":1,"file":"/reports/1/file"}        <- same id

$ ls reports
1.pdf                                                            <- exactly one new file

$ curl -si -X POST -H 'Content-Type: application/json' -d '{"force": true}' localhost:3000/reports
HTTP/1.1 201 Created   {"id":2,"file":"/reports/2/file"}        <- force: new id
```

## Project layout

```
server.js      HTTP API (routes, pipeline, idempotency)
db.js          opens report.db, creates the orders + reports tables
seed.js        deletes all orders, inserts 200 random ones (run it twice: still 200)
report.js      aggregation SQL + getReportData()
render.js      HTML template + Playwright page.pdf()
test-report.js Stage 2 checkpoint      test-pdf.js  Stage 3 checkpoint
test-e2e.js    end-to-end test (npm test)
```

`reports/` and `report.db` are generated artifacts and are in `.gitignore`; `npm run seed` is the recipe for the data.
