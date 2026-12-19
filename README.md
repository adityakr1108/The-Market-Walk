# The Market Walk

The Market Walk is an Indian marketplace with a classic storefront and a walkable 3D mall. Both share the live catalog, basket, customer accounts, and order API.

[Live storefront](https://marketwalk.adityakr1108.tech/) · [3D mall](https://marketwalk.adityakr1108.tech/mall) · [GitHub repository](https://github.com/adityakr1108/The-Market-Walk)

## Shopping and store operations

- The classic storefront opens at `/`. Browse departments, filter the catalog, inspect a product in Quick View, or use **Find in 3D** to get directions.
- The 3D mall opens at `/mall`. Use **W A S D** to move, drag to look, and press **E** or click a product to inspect it. The floor map and Mira guide help you find a department or product. **Use catalog view** works without WebGL.
- Guests can check delivery by Indian PIN before checkout. Customers sign in to order, choose counter pickup or cash on delivery where available, and view their receipts and delivery status.
- Staff sign in at `/admin-login` to manage stock, products, delivery zones, coupons, orders, and payments. Add active three- to six-digit PIN prefixes under **Delivery & discounts**. The longest active match sets the fee and delivery estimate.

React, TypeScript, and Three.js run on Cloudflare Pages. A Pages Function forwards `/market-api/*` to the Go service on Render and returns session cookies on the storefront origin. Supabase PostgreSQL stores accounts, catalog data, orders, and uploaded product photos.

## Run locally

From the repository root, install Node.js 24, npm, and Go 1.26.4 or newer:

```powershell
npm ci
npm run market:server
```

In a second terminal, run `npm run dev` and open [localhost:8080](http://localhost:8080). Vite proxies the API to `127.0.0.1:4070`.

To serve a production-style local build, run `npm run build` before starting `npm run market:server`, then open [127.0.0.1:4070](http://127.0.0.1:4070). The backend seeds the catalog from [market-server/catalog.json](market-server/catalog.json). Local runs use `market-data/galaxy.sqlite` by default. Set `MARKET_DATABASE` to change the SQLite file or `MARKET_DIST` to change the frontend build directory. Set `DATABASE_URL` to use PostgreSQL instead.

Run the backend tests with `go test ./market-server/...` and check frontend types with `npx tsc --noEmit -p tsconfig.app.json`.

## Deploy the backend on Render

| Setting | Value |
| --- | --- |
| Repository and branch | `adityakr1108/The-Market-Walk` on `main` |
| Service type and runtime | Web Service with Go |
| Root directory | Repository root |
| Build command | `go build -o market-api ./market-server` |
| Start command | `./market-api` |
| Health check | `/market-api/health` |

In **Render → Environment**, configure:

| Variable | Value |
| --- | --- |
| `HOST` | `0.0.0.0` |
| `PORT` | Render supplies the assigned port |
| `MARKET_API_ONLY` | `1` |
| `MARKET_PUBLIC_ORIGIN` | `https://marketwalk.adityakr1108.tech`, without a path or trailing slash |
| `DATABASE_URL` | Supabase PostgreSQL **Session pooler** URL on port `5432`, with `sslmode=verify-full&sslrootcert=/etc/secrets/supabase-ca.crt` |
| `MARKET_ADMIN_USERNAME` | Your staff account name |
| `MARKET_ADMIN_PASSWORD` | A unique staff password of at least 16 characters |
| `MARKET_OPERATOR_TOKEN` | Optional bearer credential for existing operator API integrations |
| `MARKET_SECURE_COOKIES` | Optional `1` to force secure cookies. The HTTPS public origin already enables them for this deployment. |

In Supabase, open **Connect** to get the session pooler URL. In the database settings, download the CA certificate. Upload it in Render as a **Secret File** named `supabase-ca.crt`. Keep database credentials and mail keys on Render. For an existing SQLite installation, follow the [SQLite import instructions](docs/market-deployment.md#1-set-up-supabase) before the first PostgreSQL startup. [Render environment and secret files](https://render.com/docs/configure-environment-variables)

Customer sessions issued by this release last 24 hours. Render uses the existing Upstash REST URL and token for the session index. Redis holds a session-token fingerprint and customer ID. PostgreSQL remains authoritative for expiration and revocation, including password resets. Existing customer sessions retain their original expiration.

## Deploy the frontend on Cloudflare Pages

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Framework preset | React (Vite) |
| Root directory | Repository root |
| Node.js | Set `NODE_VERSION` to `24` |
| Build command | `npm ci --include=dev && npm run build` |
| Build output directory | `dist` |
| `MARKET_API_ORIGIN` | `https://the-market-walk.onrender.com`, without a path or trailing slash |

Set `MARKET_API_ORIGIN` in the production Pages project's **Settings → Variables and Secrets**. It is the **Render API origin**. `MARKET_PUBLIC_ORIGIN` is the **customer-facing storefront origin** and belongs in Render. The custom domain is the default for sign-in, checkout, and password reset links. For a preview you control, configure its exact HTTPS origin in Render’s optional `MARKET_PREVIEW_ORIGINS` list. [Cloudflare Pages build settings](https://developers.cloudflare.com/pages/configuration/build-configuration/)

### Custom domain

`adityakr1108.tech` uses the Cloudflare nameservers `aron.ns.cloudflare.com` and `javon.ns.cloudflare.com`. Once the zone is **Active**, use **Workers & Pages → The Market Walk → Custom domains** to attach `marketwalk.adityakr1108.tech`. Cloudflare Pages creates the corresponding DNS record for a domain in the same account. If you change the hostname, update `MARKET_PUBLIC_ORIGIN` on Render and redeploy. [Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/)

### Google sign-in

Use an External web client in Google Auth Platform. Add `https://marketwalk.adityakr1108.tech` to Authorized JavaScript origins and leave the redirect URI blank for the popup. The canonical production site and API have a default public client ID. To override it, set the same public Client ID as `MARKET_GOOGLE_CLIENT_ID` in Render and `VITE_MARKET_GOOGLE_CLIENT_ID` in Cloudflare Pages, then deploy both. [Google Identity Services setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)

New shoppers can sign in with Google immediately. The email signup form requires an Indian mobile number. Existing shoppers sign in with their password and link a Google account with the same email from **Your account**. Google signup supports Gmail and Google Workspace accounts. Users with other Google account email addresses can register with email, then link Google from **Your account**.

### Redis catalog snapshot

In the Cloudflare Pages project's **Settings → Variables and Secrets**, set `UPSTASH_REDIS_REST_URL` to the Upstash HTTPS REST endpoint and add `UPSTASH_REDIS_REST_TOKEN` as an encrypted secret with read and write access. Use production bindings and deploy the Pages project. The function uses the existing `MARKET_API_ORIGIN` binding to rebuild the snapshot. [Upstash REST credentials](https://upstash.com/docs/redis/features/restapi)

On the Market Walk Render service, add the same `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` from the Market Walk database. Render advances the catalog revision after a committed product create, edit, archive, restore, or new order that changes stock. Without these settings, the timed refresh still runs.

Open `/market-api/catalog` once while Render is available to fill `market-walk:public:v1:catalog`. Cloudflare caches a current snapshot at the edge for up to 60 seconds. After the edge entry expires, a revision change triggers a background refresh on the next visit. The 30-minute timed refresh also picks up database changes made outside the API. The last successful Redis snapshot remains available during Render outages. The live store API is the fallback when Redis is missing or unavailable.

Use `X-Catalog-Cache` to verify the request path. `origin` indicates an initial fill, `redis` a Redis read, `edge` a Cloudflare cache hit, and `stale` a last-known snapshot while a refresh is pending.

Both storefronts use the snapshot for browsing. Product images are referenced by URL. Keep product photos on static hosting if they need to load during a Render outage. Staff, checkout, and orders use the live API, which validates current stock and prices.

## Transactional email and Gmail forwarding

The backend sends password resets, welcome emails, and order confirmations through Resend. The sender is `market@mail.adityakr1108.tech` and replies go to `support@adityakr1108.tech`.

1. In **Resend → Domains**, add `mail.adityakr1108.tech`. In this deployment, select **Tokyo** and use the sending records Resend gives you for that domain.
2. In **Cloudflare → adityakr1108.tech → DNS → Records**, add Resend’s DKIM TXT and the SPF TXT and MX return-path records with the exact names, values, and priority shown by Resend. Use **Auto configure** if offered. Wait for **Verified** in Resend. [Resend domain verification](https://resend.com/docs/dashboard/domains/introduction)
3. Create a Market Walk API key with **Sending access** scoped to `mail.adityakr1108.tech`. Add the following in Render and redeploy:

   | Variable | Value |
   | --- | --- |
   | `MARKET_RESEND_API_KEY` | Market Walk sending key from Resend |
   | `MARKET_RESEND_FROM` | `The Market Walk <market@mail.adityakr1108.tech>` |

4. In **Cloudflare → Email Service → Email Routing**, onboard the root domain `adityakr1108.tech` if needed. Add and verify your Gmail under **Destination addresses**. Under **Routing rules**, set `support@adityakr1108.tech` to **Send to an email** and select that Gmail. Keep the Cloudflare routing MX records on the root and the Resend return-path MX on its sending subdomain. The app already sets Reply-To to the support alias. [Cloudflare Email Routing](https://developers.cloudflare.com/email-service/get-started/route-emails/)

The Resend Free plan currently includes 100 emails per day and 3,000 per month, shared with Little Botanists when both apps use the same Resend team. Failed sends appear in Render logs. [Resend pricing](https://resend.com/pricing)

### Optional Apps Script fallback

If the new Resend key and sender pair is incomplete, the backend can use `MARKET_GOOGLE_SCRIPT_URL` (deployed web app URL ending in `/exec`) and `MARKET_GOOGLE_SCRIPT_SECRET`. The script properties are `RECOVERY_RELAY_SECRET` (same secret) and `RECOVERY_PUBLIC_ORIGIN` (same storefront origin). See [Apps Script deployment instructions](docs/gmail-recovery.md#1-create-the-apps-script-web-app). The legacy `MARKET_RECOVERY_FROM` setting with a Resend key only supports password resets when the Google relay is absent. Complete `MARKET_RESEND_FROM` and `MARKET_RESEND_API_KEY` settings take precedence.

## Verify a deployment

1. Check [Render health](https://the-market-walk.onrender.com/market-api/health) and [storefront health](https://marketwalk.adityakr1108.tech/market-api/health). Both should return `{"status":"ok"}`.
2. Browse the classic store and `/mall`, use **Check delivery** with a configured PIN, and place a signed-in test order. Staff can verify it under **Orders** in `/admin-login`.
3. Request a password reset for a test account and verify the link takes you to the custom storefront. For the order and reset, check **Resend → Emails**, then use Gmail’s message details to verify Reply-To.
4. To test inbound support mail, send to `support@adityakr1108.tech` from a **different** account than the Gmail destination. Check the destination Inbox and **Cloudflare Email Routing → Activity log**.

## Credits and support

Built by Aditya Kumar. See [mall photo credits](docs/mall-photo-credits.md) for image sources. This project is licensed under the MIT License. Report bugs under [GitHub Issues](https://github.com/adityakr1108/The-Market-Walk/issues).
