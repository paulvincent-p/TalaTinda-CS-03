# TalaTinda

*Bawat Tinda, May Tala.* A multi-store inventory, sales and credit (utang) ledger for sari-sari stores.

- **Live URL:** https://talatinda-cs-03.onrender.com/
- **Repository:** https://github.com/paulvincent-p/TalaTinda-CS-03
- **Architecture page:** [/architecture](https://talatinda-cs-03.onrender.com/architecture) (also in [docs/architecture.html](docs/architecture.html))
- **Compare page (AI slop vs engineered):** [/compare.html](https://talatinda-cs-03.onrender.com/compare.html)
- **Case study:** CS-03 Sari-Sari Store Inventory and Utang Ledger (ELEC 3, SY 2026-2027)

> The live site runs on Render's free plan. It sleeps after 15 minutes without visitors and takes about a minute to wake up. Its data is temporary (see section 13).

## 2. Problem statement, objectives and intended users

**Problem.** Many sari-sari stores keep stock and customers' utang in handwritten notebooks. Items run out unnoticed, totals are added by hand, and nobody can say exactly who owes what.

**Objectives.**
1. Keep an accurate, always-current stock count for every product.
2. Record cash, GCash and utang sales in seconds and deduct stock automatically.
3. Derive every customer's balance from the ledger (charges minus payments) so it cannot be edited by mistake.
4. Let owners collect utang online (GCash / QR Ph, test mode) and read daily and monthly reports.

**Intended users.**

| Role | What they do |
|---|---|
| Store owner | Registers a store, manages products, stock, customers, helpers, reports and exports |
| Store helper | Records sales, looks up products and customers, records payments (no cost prices, reports or user management) |

## 3. Features

| Login | Dashboard | Phone |
|---|---|---|
| ![Login](docs/compare/login-after.png) | ![Dashboard](docs/compare/dashboard-after.png) | ![Dashboard on a phone](docs/compare/dashboard-phone-after.png) |

- Multi-store accounts: anyone can register a store; each store only sees its own data
- Products with categories, barcode, photo, cost and selling price, and low-stock alerts
- Barcode lookup of product names from Open Food Facts (external API)
- Sales screen with a cart, cash change calculator, and **cash, GCash or utang** payment (one database transaction per sale)
- GCash checkout for sales (Xendit test mode or simulated): the sale is recorded only after payment is confirmed
- Customer utang ledger with partial and full payments, plus online payment links
- Stock-in, corrections and a full stock movement history
- Dashboard, daily and monthly reports with a cash / GCash / utang breakdown, best sellers, inventory value, CSV export
- Owner and helper roles enforced on the server
- Accessible, responsive interface (phone, tablet, desktop)

## 4. Tech stack

| Part | Choice |
|---|---|
| Language / runtime | JavaScript (ES Modules), Node.js 22 or newer |
| Framework | Express 4 |
| Database | SQLite (`better-sqlite3`, with Node's built-in `node:sqlite` as a fallback) |
| Frontend | Plain HTML, CSS and JavaScript; Lucide icons, Chart.js (CDN) |
| npm packages | `express`, `helmet`, `cors`, `better-sqlite3` |
| Testing | Node.js built-in test runner (`node:test`, `node:assert`) |
| Payments | Xendit Invoices in test mode, or the built-in simulated checkout |
| Hosting | Render free web service |

There are no `devDependencies`: the test runner, watch mode and `.env` loading are built into Node.js.

## 5. System architecture

Open **[/architecture](docs/architecture.html)** for the layered diagram, the build pipeline and the runtime flows (utang sale, online payment, GCash sale, barcode lookup).

```text
Browser (owner / helper)
   |  HTTPS, JSON, Bearer token
Express app  ->  middleware  ->  routes  ->  controllers  ->  services
   |                                                        |
SQLite (data/talatinda.db)               Open Food Facts, Xendit (server side only)
```

## 6. Course topics map

| Syllabus topic | File and function where it is used |
|---|---|
| JavaScript fundamentals (variables, constants, data types, operators, conditionals, loops, arrays, objects) | `src/services/calc.js` (`saleTotal` loop, `isLowStock`, `outstandingBalance`); `src/services/sales.service.js` (`createSale` builds a `Map` and loops over cart lines) |
| Functions and methods (parameters, return values, arrow functions, built-in string, array and object methods) | `calc.js`: `lineTotal`, arrow `isLowStock`, **`paymentBreakdown` (uses `Object.entries()`)**; `src/utils/validate.js` (`str` uses `.trim()`); `src/services/report.service.js` (`.map`, `.reduce`); `src/services/inventory.service.js` (`listProducts` `.map`) |
| Callback functions | `src/events/listeners.js` (`logLine` uses `fs.mkdir` and `fs.appendFile` callbacks; `appEvents.on(...)` listeners); `src/db/seed.js` (`loadSeedData` uses `fs.readFile(path, cb)`); array callbacks in `report.service.js` |
| Sync vs async, blocking vs non-blocking | **Async:** `src/services/openFoodFacts.service.js` (`lookupBarcode`), `src/services/payment.service.js` (`createPaymentRequest`, `createSalePaymentRequest`), `src/utils/csvExport.js` (`writeCsv`), `logLine`. **Sync helpers:** `src/services/calc.js` (pure maths), SQLite calls (better-sqlite3 is synchronous and fast for one small file), `src/utils/imageStore.js` (writes one photo of at most 600 KB). Network calls and CSV file writes never block a request handler. |
| Promises (`.then`, `.catch`, `.finally`, `async/await`) | `.then/.catch/.finally` chain: `src/controllers/product.controller.js` (`lookup`). `async/await`: `openFoodFacts.service.js`, `payment.service.js`, `src/db/seed.js`, `src/db/database.js` (top-level `await`) |
| Error handling (`throw`, `try/catch/finally`, async errors) | `src/utils/errors.js` (`HttpError`); `src/db/database.js` (`transaction`: try/catch with rollback; `loadDriver` falls back when the native driver cannot load); `openFoodFacts.service.js` (try/catch around `fetch`); `src/middleware/errorHandler.js` (one error middleware returning `{ "error": "..." }`); `src/utils/asyncHandler.js`; `public/js/ui.js` (`onSubmit` try/catch/finally) |
| Modules (ES Modules, CommonJS awareness) | `"type": "module"` in `package.json`; every file in `src/` uses `import`/`export`; `src/db/database.js` imports the CommonJS package `better-sqlite3` with `import()`; `import.meta.dirname` replaces CommonJS `__dirname` |
| npm and `package.json` | `package.json`: scripts `prestart`, `start`, `dev`, `test`, `seed`, `test:slop`; `dependencies`; `engines` |
| Built-in modules (`fs`, `path`, `events`, `crypto`, `url`) | `fs` + `path`: `src/utils/csvExport.js`, `imageStore.js`, `listeners.js`, `seed.js`. `events`: `src/events/appEvents.js` (`EventEmitter`), emitted in `sales.service.js` and `inventory.service.js`. `crypto`: `auth.service.js` (`scryptSync`, `randomBytes`, `createHmac`, `timingSafeEqual`), `payment.service.js` (`randomUUID`, `timingSafeEqual`). `url`: `seed.js` (`pathToFileURL`). `node:test`: `test/` |
| Web server, HTTP methods, REST, endpoints, JSON | `src/app.js`, `src/routes/*.js`, `src/controllers/*.js` (section 7); GET, POST, PUT and DELETE are all used |
| Middleware (built-in, custom, third-party, error-handling) | Built-in: `express.json()`, `express.static()`. Custom: `src/middleware/logger.js`, `security.js`, `auth.js`, `role.js`. Third-party: `helmet`, `cors` (`src/app.js`). Error-handling: `src/middleware/errorHandler.js` |
| Git and GitHub | The group repository (section 16) |

## 7. RESTful API

All endpoints are under `/api`, send and receive JSON, and need `Authorization: Bearer <token>` unless the role column says **public**. Errors always look like `{ "error": "Quantity must be at least 1" }`.
Status codes used: 200, 201, 400 (validation), 401 (not logged in), 403 (wrong role), 404, 409 (conflict, for example not enough stock), 429, 502 and 503 (external service).

| Method | Path | Description | Request body | Sample response | Role |
|---|---|---|---|---|---|
| GET | `/api/health` | Health check | none | `{ "status": "ok" }` | public |
| POST | `/api/auth/register` | Create a store and its owner | `{ "storeName", "name", "email", "password" }` | `201 { "token", "user" }` | public |
| POST | `/api/auth/login` | Log in | `{ "email", "password" }` | `{ "token", "user": { "role": "owner" } }` | public |
| GET | `/api/auth/me` | Current user | none | `{ "user": { "id", "role", "store_name" } }` | any |
| GET | `/api/users` | List the store's users | none | `[ { "id", "name", "role", "active" } ]` | owner |
| POST | `/api/users` | Add a helper | `{ "name", "email", "password" }` | `201 { "id", "role": "helper" }` | owner |
| PUT | `/api/users/:id` | Rename, (de)activate, reset password | `{ "active": false }` | `{ "id", "active": false }` | owner |
| GET | `/api/categories` | List categories | none | `[ { "id", "name" } ]` | any |
| POST | `/api/categories` | Add a category | `{ "name" }` | `201 { "id", "name" }` | owner |
| GET | `/api/products` | List products (`?search=&category_id=&low=1&include_archived=1`) | none | `[ { "id", "name", "stock", "low_stock" } ]` (no `cost_price` for helpers) | any |
| GET | `/api/products/:id` | One product | none | `{ "id", "name", "selling_price" }` | any |
| POST | `/api/products` | Add a product (optional `image` data URL and `barcode`) | `{ "name", "cost_price", "selling_price", "initial_stock" }` | `201 { "id", "stock" }` | owner |
| PUT | `/api/products/:id` | Update, archive or restore, change or remove the photo | `{ "selling_price": 55 }` | `{ "id", "selling_price": 55 }` | owner |
| DELETE | `/api/products/:id` | Delete, or archive when it has history | none | `{ "archived": true, "deleted": false }` | owner |
| POST | `/api/products/:id/stock` | Stock-in or correction | `{ "type": "stock_in", "quantity": 5 }` | `{ "id", "stock": 15 }` | owner |
| GET | `/api/stock-movements` | Stock history | none | `[ { "type", "quantity_change", "stock_after" } ]` | owner |
| GET | `/api/lookup/barcode/:code` | Look up a product name (Open Food Facts) | none | `{ "barcode", "name", "brand", "source" }` | any |
| GET | `/api/customers` | List customers with balances | none | `[ { "id", "name", "balance" } ]` | any |
| GET | `/api/customers/:id` | One customer | none | `{ "id", "name", "balance" }` | any |
| POST | `/api/customers` | Add a customer | `{ "name", "phone?", "address?" }` | `201 { "id", "balance": 0 }` | any |
| PUT | `/api/customers/:id` | Edit or archive (only when the balance is 0) | `{ "phone": "0917..." }` | `{ "id" }` | owner |
| DELETE | `/api/customers/:id` | Delete, or archive when the customer has history (refused while they owe) | none | `{ "archived": true, "deleted": false }` | owner |
| GET | `/api/customers/:id/ledger` | Ledger with running balance and online payments | none | `{ "balance", "transactions": [], "payments": [] }` | any |
| POST | `/api/sales` | Record a cash or utang sale | `{ "payment_type": "cash", "items": [ { "product_id": 1, "quantity": 2 } ] }` (utang also needs `customer_id`) | `201 { "id", "total", "items" }` | any |
| GET | `/api/sales` | Sales history (`?date=&from=&to=`), each row has `payment_method` | none | `[ { "id", "total", "payment_method": "gcash" } ]` | any |
| GET | `/api/sales/:id` | One sale with items | none | `{ "id", "items": [] }` | any |
| POST | `/api/credits/payment` | Record a payment (cannot exceed the balance) | `{ "customer_id", "amount", "note?" }` | `201 { "balance" }` | any |
| POST | `/api/payments` | Create an online payment link for a customer's utang (test mode) | `{ "customer_id", "amount" }` | `201 { "status": "pending", "invoice_url" }` | any |
| POST | `/api/payments/sales` | Create a GCash checkout for a cart (prices come from the database; no sale is recorded until it is paid) | `{ "items": [ { "product_id", "quantity" } ] }` | `201 { "status": "pending", "invoice_url", "amount" }` | any |
| GET | `/api/payments/mode` | `xendit`, `simulate` or `off` | none | `{ "mode": "simulate", "test_mode": true }` | any |
| POST | `/api/payments/webhook/xendit` | Xendit callback: checks the `x-callback-token` and the paid amount; unknown invoices are acknowledged and ignored | provider payload | `{ "status": "paid" }` | public (token) |
| GET | `/api/payments/simulated/:ref` | Simulated checkout details | none | `{ "amount", "customer_name" }` | public (ref) |
| POST | `/api/payments/simulated/:ref/pay` | Pay in the simulated checkout | none | `{ "status": "paid" }` | public (ref) |
| GET | `/api/dashboard` | Dashboard figures (owner full, helper reduced) | none | `{ "product_count", "low_stock": [] }` | any |
| GET | `/api/reports/daily` | `?date=YYYY-MM-DD`; summary includes `payment_breakdown` | none | `{ "summary", "best_sellers", "sales" }` | owner |
| GET | `/api/reports/monthly` | `?month=YYYY-MM` | none | `{ "summary", "days" }` | owner |
| GET | `/api/reports/inventory` | Inventory value | none | `{ "cost_value", "retail_value" }` | owner |
| GET | `/api/reports/credit` | Who owes what | none | `{ "total", "customers": [] }` | owner |
| GET | `/api/reports/export` | CSV download (`?type=sales`, `inventory` or `credit`) | none | CSV file | owner |

## 8. External APIs

| API | Link | Purpose | Key |
|---|---|---|---|
| Open Food Facts | https://world.openfoodfacts.org/data | Product name from a barcode (`src/services/openFoodFacts.service.js`). Called from the server with a User-Agent, a 5 second timeout and a 1 hour cache, with friendly messages for not found, rate limit and network errors. | None |
| Xendit Invoices (test mode) | https://docs.xendit.co/ | GCash / QR Ph checkout to collect utang and to pay for sales (`src/services/payment.service.js`). The webhook is verified with `XENDIT_CALLBACK_TOKEN` and the paid amount. | Test secret key |

**Payments are test mode only.** Without Xendit keys the app uses a built-in simulated checkout (`/pay-demo.html`), so the whole flow can be shown without any account. Never use real card numbers or live keys. The amount is always read from the database, never from the browser. A GCash sale is recorded only when the paid webhook arrives, and a webhook delivered twice records the sale once.

**Xendit test-mode setup** (no business verification is needed; test mode uses virtual funds)
1. Sign up at https://dashboard.xendit.co, verify your email, answer the basic business questions and choose **I'll try Xendit features first** (do not upload documents).
2. Check the label at the bottom left of the dashboard says **Test Mode** (click the business name to switch).
3. **Settings > API Keys > Generate Secret Key** with *Money-in products: Write*. Copy it to `XENDIT_SECRET_KEY`.
4. **Settings > Webhooks > View Webhook Verification Token**. Copy it to `XENDIT_CALLBACK_TOKEN`.
5. **Settings > Webhooks > Invoices paid**: `https://talatinda-cs-03.onrender.com/api/payments/webhook/xendit`, then **Test & save**.
6. Set `PAYMENTS_MODE=xendit` on Render and redeploy.

Test barcodes for Open Food Facts: `3017620422003` (Nutella) and `5449000000996` (Coca-Cola).

## 9. Installation and run

Requires Node.js 22 or newer.

```bash
git clone https://github.com/paulvincent-p/TalaTinda-CS-03.git
cd TalaTinda-CS-03
cp .env.example .env        # Windows: copy .env.example .env
npm start                   # installs dependencies, then starts the server
npm run dev                 # local development on http://localhost:3000, restarts on save
npm test                    # unit and API tests
npm run seed                # (re)load sample data into an EMPTY database
```

`npm start` runs `npm install` first (`prestart`). On the first start with an empty database the server loads the sample data automatically (`AUTO_SEED=true`).

## 10. Environment variables

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | Server port (hosts set it) | `3000` |
| `NODE_ENV` | `development`, `production` or `test` | development |
| `DB_PATH` | SQLite file | `./data/talatinda.db` |
| `UPLOAD_DIR` | Product photo folder | `./data/uploads` |
| `AUTH_SECRET` | Signs login tokens. **Required in production** | dev-only value |
| `TZ_OFFSET_HOURS` | Hours ahead of UTC for timestamps | `8` |
| `AUTO_SEED` | Load sample data when the database is empty | `true` |
| `LOG_TO_FILE` | Write `logs/access.log` and `logs/events.log` | `true` |
| `CORS_ORIGIN` | Allow one other website to call the API | blank (same site only) |
| `PAYMENTS_MODE` | `simulate`, `xendit` or `off`; blank means Xendit when a key is set, otherwise simulate | blank |
| `XENDIT_SECRET_KEY` | Xendit **test** secret key | blank |
| `XENDIT_CALLBACK_TOKEN` | Webhook verification token | blank |
| `APP_BASE_URL` | Public URL used for payment redirects | `http://localhost:PORT` |

Real secrets live only in `.env` (ignored by Git) and in Render's environment settings.

## 11. Database setup and sample data

Schema: [src/db/schema.sql](src/db/schema.sql). The tables are created automatically on start.

```mermaid
erDiagram
  stores ||--o{ users : has
  stores ||--o{ products : has
  stores ||--o{ customers : has
  stores ||--o{ sales : has
  categories ||--o{ products : groups
  sales ||--|{ sale_items : contains
  products ||--o{ sale_items : sold_as
  products ||--o{ stock_movements : tracked_by
  customers ||--o{ credit_transactions : owes
  customers ||--o{ payments : pays_with
  users ||--o{ sales : records
  sales ||--o| sale_payment_checkouts : paid_by
```

**Seed:** `npm run seed` (also automatic on an empty database). It is deterministic and uses made-up names. Every password is stored as a scrypt hash.

| Role / table | Sample rows |
|---|---|
| Users with role `owner` | 20 |
| Users with role `helper` | 20 |
| stores | 20 |
| products | 200 |
| customers | 67 |
| sales | 98 |
| sale_items | 201 |
| credit_transactions | 68 |
| stock_movements | 401 |
| payments | 20 |

**Test accounts (test data only):**

| Role | Email | Password |
|---|---|---|
| Owner | `owner01@talatinda.test` to `owner20@talatinda.test` | `owner1234` |
| Helper | `helper01@talatinda.test` to `helper20@talatinda.test` | `helper1234` |

To show a new user: open the login page, choose **Create a store account**, register, and log in as that owner. Or log in as an owner and add a helper on the Users page.

## 12. Testing

```bash
npm test                          # all tests
npm test > docs/test-results.txt  # save the output
```

106 tests with `node:test` in `test/*.test.js` and `test/contract/`:
- business logic with positive, negative and boundary cases (`calc`, `validate`, sales, stock, credit, customers)
- async functions, both resolved and rejected (barcode lookup, payments)
- every REST endpoint family on a test port (200, 201, 400, 401, 403, 404, 409), store isolation, and the sample-data counts
- Xendit webhooks: wrong token, wrong amount, paid twice, failed, expired and unknown invoices
- the external API and the payment provider are **mocked** with `mock.fn()` and `mock.method()`, so tests never need the internet
- checkout **contract tests** that run the same rules against the engineered version and the AI-slop version (section 14)

Latest output: [docs/test-results.txt](docs/test-results.txt).

### Testing failed, expired and abandoned payments

Xendit's test checkout offers a simulated *success*. Failure paths are tested like this:

1. **Abandoned or cancelled:** create a GCash checkout and close the Xendit tab without paying. No sale is recorded and the stock does not change.
2. **Failed or expired:** copy the `external_id` of a pending checkout (browser DevTools > Network > the `sales` response) and send Xendit's callback yourself:

```bash
curl -X POST https://talatinda-cs-03.onrender.com/api/payments/webhook/xendit \
  -H "Content-Type: application/json" -H "x-callback-token: <XENDIT_CALLBACK_TOKEN>" \
  -d '{"external_id":"<external_id>","status":"FAILED"}'
```

   The reply is `{"status":"failed"}` (or `expired` for `"status":"EXPIRED"`); no sale is recorded and the stock is unchanged.
3. **Security cases:** a wrong token returns 401, a `PAID` message with the wrong `paid_amount` returns 409, and a `PAID` message sent twice records the sale once. All of these are also covered by `test/payment.test.js` and `test/extras.test.js`.


## 13. Deployment

Platform: Render free web service. `render.yaml` is included, so the repository can also be deployed as a Blueprint.

1. Push the repository to GitHub.
2. Render dashboard: **New > Web Service** (or **Blueprint**), pick the repository. Build command `npm install`, start command `npm start`.
3. Set the environment variables from section 10. These are required: `NODE_ENV=production`, **`AUTH_SECRET`** (a long random string; the app refuses to start without it in production), `NODE_VERSION=22`, `AUTO_SEED=true`, `LOG_TO_FILE=false` and `APP_BASE_URL`. For payments also set `PAYMENTS_MODE=xendit`, `XENDIT_SECRET_KEY` and `XENDIT_CALLBACK_TOKEN`.
4. After the deploy, open the URL, log in with a test owner, and try a sale, the barcode lookup, an utang payment and a GCash sale.

Troubleshooting a deploy:

| Symptom in the Render log or site | Fix |
|---|---|
| `AUTH_SECRET must be set in production` | Add `AUTH_SECRET` in Render > Environment |
| Build uses a very new Node version | Set `NODE_VERSION=22` |
| Checkout opens `/pay-demo.html` instead of Xendit | `PAYMENTS_MODE` is `simulate` or the key is missing |
| Payment stays `pending` | Check the webhook URL and that the token equals `XENDIT_CALLBACK_TOKEN` |
| Site takes about a minute to load | The free service was asleep; wait and refresh |

Free-tier limits that affect the demo:
- The service sleeps after 15 minutes without traffic and takes about a minute to wake. Open the site before presenting.
- There is no permanent disk, so the SQLite file and uploaded photos reset on every restart. The server loads the sample data again automatically, so data created on the live site is temporary.
- Xendit webhooks are only delivered while the service is awake.

## 14. AI slop vs. engineered comparison

Open **[/compare.html](https://talatinda-cs-03.onrender.com/compare.html)** in the running system. It shows the before and after screenshots (login and dashboard, desktop and phone) from `docs/compare/`.

**One feature before and after: checkout.** The unreviewed AI version of the checkout is kept in `ai-slop/` (never deployed). The engineered version is `createSale()` in `src/services/sales.service.js`.

| Area | AI slop (first version, accepted as is) | Engineered (this project) |
|---|---|---|
| Code structure | one file mixing routes, SQL and logic | routes, controllers, services, middleware, db, utils (ES Modules) |
| Readability | long handler, repeated code | small functions; pure business logic in `calc.js` |
| Validation | none or in the browser only | server-side on every POST and PUT with one error format |
| Error handling | crashes or returns HTML errors | `try/catch`, one error middleware, friendly external-API failures |
| Security | trusts the browser's price, no login or roles, secrets in code | prices from the database, hashed passwords, signed tokens, role checks on the server, store isolation, helmet and CSP, secrets only in `.env` |
| Accessibility | low contrast, unlabelled fields | labelled fields, focus styles, AA contrast, keyboard dialogs, reduced motion |
| Responsiveness | breaks on phones | mobile menu, sticky cart bar, no sideways scrolling |
| Performance | repeated queries and full reloads | indexed queries, cached barcode lookups, photos resized in the browser |
| Tests | none | 106 `node:test` tests |
| Documentation | none | this README, the endpoint table, the architecture page |

**Proof with tests.** `test/contract/checkout.contract.test.js` holds nine checkout rules (correct total, browser price ignored, oversell refused, bad quantities refused, empty cart, unknown product, utang without customer, no login gives 401, broken JSON gives 400). They pass against the engineered version with `npm test`. Run the same file against the slop version:

```bash
CHECKOUT_BASE_URL=http://localhost:4000 CHECKOUT_TOKEN= CHECKOUT_PRODUCT_ID=1 CHECKOUT_PRODUCT_PRICE=54 npm run test:slop
```

| Checkout rule | Engineered | AI slop |
|---|---|---|
| Valid cash sale returns 201 and the right total | pass | see `docs/slop-test-results.txt` |
| Browser price is ignored | pass | see `docs/slop-test-results.txt` |
| Overselling is refused | pass | see `docs/slop-test-results.txt` |
| Zero and negative quantities refused | pass | see `docs/slop-test-results.txt` |
| Empty cart refused | pass | see `docs/slop-test-results.txt` |
| Unknown product refused | pass | see `docs/slop-test-results.txt` |
| Utang sale without a customer refused | pass | see `docs/slop-test-results.txt` |
| No login gives 401 | pass | see `docs/slop-test-results.txt` |
| Broken JSON gives 400 | pass | see `docs/slop-test-results.txt` |

## 15. AI usage disclosure

AI tools were used and every file was reviewed, run and tested by the group.
- **Claude (Anthropic):** drafted the first version of the backend, the interface, the tests and the architecture page from the group's prompts and the course guide.
- **Group work:** reviewing and editing the code, the GCash checkout for sales, the screenshots and the AI-slop comparison, deployment, the Xendit setup and testing.
- Every member can explain the final code in their own words.

## 16. Contributors

| Name | GitHub username | Role |
|---|---|---|
| _Paul Vincent Pavo_ | [@paulvincent-p](https://github.com/paulvincent-p) | _Project lead, backend, Deployment and payments_ |
| _Mariel Viray_ | [@23ln5124ms-ship-it](https://github.com/23ln5124ms-ship-it)| _Member, Frontend and design_ |
| _Marie Anthonette Rodrigueza_ | [@Meriyaann] (https://github.com/rodriguezamarieanthonette2004-glitch)| _Member, Tests and documentation_ |

## Folder structure

```text
TalaTinda-CS-03/
├── src/
│   ├── server.js            starts the app (auto-seeds an empty database)
│   ├── app.js               Express app and middleware order
│   ├── config/              environment settings
│   ├── routes/              one file per resource
│   ├── controllers/         request handling
│   ├── services/            business logic and external APIs
│   ├── middleware/          auth, role, logger, security headers, error handler
│   ├── events/              EventEmitter and listeners
│   ├── db/                  schema.sql, database.js, seed.js, seed-data.json
│   └── utils/               validation, errors, csv, images, cache, time
├── public/                  the web interface (HTML, CSS, JavaScript)
├── docs/                    architecture.html, test-results.txt, compare/
├── ai-slop/                 the unreviewed AI checkout (never deployed)
├── test/                    *.test.js and contract/
├── render.yaml  .env.example  .gitignore  package.json
```