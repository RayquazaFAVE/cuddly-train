# Account server (Cloudflare Worker + D1)

Real accounts for Mining Simulator: usernames and passwords checked on a server,
sessions that work on any device, and no email address collected from players.

This folder is the whole backend — one JavaScript file and one SQL file. It runs on
Cloudflare's free plan:

| | Free limit | Why it is enough |
| --- | --- | --- |
| Worker requests | 100,000 per day | a sign-in is one request |
| D1 storage | 5 GB | an account is a few hundred bytes |
| D1 rows read | millions per day | |

No credit card and no server to maintain. Workers do not sleep when idle, and D1
keeps its data permanently.

## One-time setup (about ten minutes, all in a browser)

1. **Make a Cloudflare account** at <https://dash.cloudflare.com/sign-up> (free).
2. **Create the database.** In the dashboard open **Storage & Databases → D1 →
   Create database**, name it `mining-accounts`.
3. **Create the Worker.** Open **Compute → Workers & Pages** and click **Create
   application** (top-right — there is no plain "Create" button, and the direct link
   <https://dash.cloudflare.com/?to=/:account/workers-and-pages/create> works too).
   Under **Ship something new** choose **Select a template → Hello World**, name it
   `mining-simulator-accounts`, and **Deploy**. Then open the Worker, choose
   **Edit code**, select everything and delete it, paste the whole of
   [`worker.mjs`](worker.mjs), and **Deploy** again. If a "Create a Worker" option
   appears greyed out, ignore it — the template route reaches the same editor.
4. **Connect the database to the Worker.** Open the Worker → **Settings →
   Bindings → Add → D1 database**. Set the variable name to exactly **`DB`** and
   pick `mining-accounts`. Save/Deploy so the binding is active.
5. **Create the tables.** Open **Storage & Databases → D1 → mining-accounts →
   Console**, paste the whole of [`schema.sql`](schema.sql), and **Execute**.
6. **Check it is alive.** Visit `https://YOUR-WORKER.workers.dev/health`. You
   should see `{"ok":true,"service":"mining-simulator-accounts"}`.
7. **Tell the game where it lives.** Open `js/cloud-config.js` and put the URL in:

   ```js
   window.MINING_CLOUD = { url: 'https://YOUR-WORKER.workers.dev' };
   ```

   Commit and push. The sign-in sheet now says "works on any device", and every
   sign-up and sign-in goes through the Worker.

### Already set up? Update for cloud saves

1. In the D1 **Console**, paste the whole of [`slots-migration.sql`](slots-migration.sql) and **Execute**. (For a brand-new database, paste [`schema.sql`](schema.sql) instead.)
   It only adds the new `saves` table; existing accounts are untouched.
2. Open the Worker → **Edit code**, replace everything with [`worker.mjs`](worker.mjs),
   and **Deploy**.

### Lock it to your site (recommended)

By default the Worker answers any website. Once you know your game's address,
open the Worker → **Settings → Variables and Secrets → Add**, create a variable
named `ALLOWED_ORIGINS`, and set it to your site (comma-separate several):

```
https://your-game.onrender.com,http://localhost:8000
```

Redeploy. Requests from other origins still get a response, but the browser will
refuse to hand it to their page.

## Upgrading an existing database (achievements)

If your database was created before achievements, open the D1 console and run
[`progress-migration.sql`](progress-migration.sql) once. It adds the `progress` column.
Do not run it twice (SQLite reports the column already exists). New databases get the
column from `schema.sql`.

## API

All routes accept and return JSON. Private routes need `Authorization: Bearer <token>`.

| Method & path | Body | Returns |
| --- | --- | --- |
| `GET /health` | — | `{ ok: true }` |
| `POST /signup` | `{ username, password }` | `201 { token, user }` |
| `POST /login` | `{ username, password }` | `{ token, user }` |
| `POST /logout` | — | `204`, session deleted |
| `GET /me` | — | `{ user }` |
| `PATCH /me` | `{ username }` | `{ user }` |
| `DELETE /me` | `{ password }` | `204`, account and sessions deleted |
| `GET /save` | — | `{ save: { text, savedAt } }` or `{ save: null }` |
| `PUT /save` | `{ text }` (the save file as text, up to 900 KB) | `{ save }` |

`user` is `{ id, username, createdAt }`. Errors are `{ error: "..." }` with a
status code: `400` bad input, `401` bad credentials or expired session, `403`
wrong password on delete, `409` username taken, `413` body too large, `429` rate
limited.

## Security notes

- **Passwords** are hashed with PBKDF2-HMAC-SHA256, 100,000 iterations, and a
  random 16-byte salt per account. The iteration count is stored per row so it can
  be raised later. Plain text is never stored or logged.
- **Sessions** are 32 random bytes. Only their SHA-256 hash is stored, so the
  database alone cannot be used to hijack an account. They last 30 days and extend
  on use.
- **Brute force**: 8 wrong passwords lock the account for 5 minutes; each network
  address also gets 40 sign-up/sign-in attempts per 10 minutes.
- **Enumeration**: a wrong password and an unknown username return the same message.
- **Size limits**: request bodies over 8 KB are refused before parsing.
- **What is not here**: password recovery (no email is collected), CAPTCHA
  (Cloudflare can add Turnstile later), and server-side save files.

## Costs, honestly

Free tier is genuinely free. The realistic ceilings: 100k requests/day means
tens of thousands of sign-ins per day, which is far beyond a playtest. If it ever
does grow, Workers Paid is $5/month — you would delete it rather than pay.

## Testing

The Worker has a dependency-free test suite that runs the real routes against real
SQLite (Node's built-in), so the schema and SQL are exercised too:

```bash
node --test tests/*.test.js
```

`tests/worker.test.js` covers sign-up, login, sessions, renaming, lockout, rate
limiting, deletion, expiry and CORS. The cloud-mode tests in `tests/game.test.js`
run the actual game client against this Worker in-process — no network needed.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Game says "Could not reach the account server" | `js/cloud-config.js` URL is wrong, or the Worker was not deployed |
| Browser console shows a CORS error | `ALLOWED_ORIGINS` does not include the site you are testing on |
| `500` on sign-up | The `DB` binding is missing, or `schema.sql` was never run |
| `429` while testing | Rate limits: wait a few minutes, or use a different username |
| Accounts vanish after a redeploy | The D1 binding points at a different database than the one with the tables |
