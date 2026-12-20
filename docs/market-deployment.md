# Deploy The Market Walk

Cloudflare Pages serves the React frontend. Its Pages Function forwards `/market-api/*` to Render and preserves the same website address in the browser, including when the API sets a customer session cookie. Render runs only the Go API. Supabase PostgreSQL stores the catalog, accounts, orders, memberships, and uploaded product photos.

## 1. Set up Supabase

1. Create a separate Supabase project for The Market Walk.
2. In **Connect**, copy the **Session pooler** connection string on port **5432**. Set `sslmode=verify-full` and `sslrootcert` to the location of the CA file downloaded from the project's database settings. Keep the connection string in server-side environment variables. [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) · [SSL configuration](https://supabase.com/docs/guides/database/psql)
3. For a fresh store, let the first API startup seed the catalog. To retain existing SQLite data, import **before the first API startup**. Pause writes to SQLite, keep a backup, and set `DATABASE_URL` in the local shell using the CA file’s local path. The destination must be a fresh Market Walk schema.

```powershell
$env:DATABASE_URL = Read-Host -MaskInput "Supabase session pooler URL with local CA path"
go run ./market-server import-sqlite market-data/galaxy.sqlite
Remove-Item Env:DATABASE_URL
```

The import copies product records, stock, uploaded photos, accounts, orders, and payment history in one transaction. Existing customers can sign in with their current passwords. The source database is read-only during import, and the importer refuses a destination containing Market Walk data.

## 2. Create the Render API service

Use the repository root and the branch containing these changes. Create a **Web Service** with the **Go** runtime and choose Free if its limits fit the launch. [Render Go setup](https://render.com/docs/deploy-go-nethttp) · [Render Free services](https://render.com/docs/free)

| Setting | Value |
| --- | --- |
| Build command | `go build -o market-api ./market-server` |
| Start command | `./market-api` |
| Health check path | `/market-api/health` |
| `HOST` | `0.0.0.0` |
| `MARKET_API_ONLY` | `1` |
| `MARKET_PUBLIC_ORIGIN` | Your exact public **frontend** origin, such as `https://your-project.pages.dev`, with no trailing slash |
| `MARKET_ADMIN_USERNAME` | The staff username, for example `market-admin` |
| `MARKET_ADMIN_PASSWORD` | A unique staff password of at least 16 characters, stored as a Render secret |
| `MARKET_PREMIUM_6_MONTHS_PRICE_PAISE` | Optional six-month price override in paise. Default: 49,900 paise (499 INR) |
| `MARKET_PREMIUM_1_YEAR_PRICE_PAISE` | Optional one-year price override in paise. Default: 89,900 paise (899 INR) |
| `MARKET_RESEND_API_KEY` | Resend sending API key for customer password recovery. Store it as a Render secret. |
| `MARKET_RECOVERY_FROM` | A sender on a verified Resend domain, for example `The Market Walk <accounts@your-domain.example>` |
| `MARKET_OPERATOR_TOKEN` | Optional bearer credential for existing operator API integrations |
| `DATABASE_URL` | The Supabase session pooler URL with `sslmode=verify-full&sslrootcert=/etc/secrets/supabase-ca.crt` |

Upload the downloaded Supabase CA as a Render secret file named `supabase-ca.crt`. Let Render supply `PORT`. PostgreSQL and uploaded photos persist in Supabase, so the Render service uses no persistent disk. [Render environment variables and secret files](https://render.com/docs/configure-environment-variables)

Password recovery sends a single-use link that expires after 30 minutes. For Gmail on Render Free, follow the [Google Apps Script recovery setup](gmail-recovery.md). For Resend, configure both email variables with the HTTPS `MARKET_PUBLIC_ORIGIN` and verify your sending domain before testing with a customer inbox. [Resend domain setup](https://resend.com/docs/dashboard/domains/introduction)

### Order updates and Premium reminders

Set `MARKET_RESEND_API_KEY` and `MARKET_RESEND_FROM` for order milestone and Premium reminder emails. If using the Google Apps Script relay instead, redeploy the updated relay from this repository. The backend checks its persistent email queue every minute while the service runs. If the service sleeps, it checks again after startup. A timed Premium plan becomes eligible for one reminder during its last seven days. A paid renewal starts when the existing plan ends.

Staff can cancel an unpaid order before it leaves the store. Cancellation restores its quantity exactly once. The Catalog panel shows items at five units or fewer and the latest 100 stock changes since this feature was enabled.

## 3. Create the Cloudflare Pages frontend

1. In Cloudflare **Workers & Pages**, create a Pages project and connect the same GitHub repository. Select the branch with these changes.
2. Set the framework to **React (Vite)**, build command to `npm run build`, and output directory to `dist`. Keep the repository root as the build root. [Pages build settings](https://developers.cloudflare.com/pages/configuration/build-configuration/)
3. In **Settings → Variables and Secrets**, add the production variable `MARKET_API_ORIGIN` with the exact Render HTTPS origin, such as `https://your-api.onrender.com`, with no trailing slash. Deploy after saving it. [Pages Function bindings](https://developers.cloudflare.com/pages/functions/bindings/)
4. If you change the public frontend domain, update `MARKET_PUBLIC_ORIGIN` on Render to match. To enable checkout on a preview you control, add its exact HTTPS origin to the comma-separated `MARKET_PREVIEW_ORIGINS` variable on Render. Set the preview project's `MARKET_API_ORIGIN` to that Render backend. Password reset links continue to use the canonical storefront.

### Google sign-in on a Pages preview

Use a stable branch preview hostname for phone testing. In Google Auth Platform, open the Market Walk OAuth web client and add the exact HTTPS preview origin under **Authorized JavaScript origins**. For example, `https://your-branch.the-market-walk.pages.dev`. Enter the origin without `/mall` or a trailing slash. The popup flow needs no redirect URI. [Google Identity Services client setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)

Set `VITE_MARKET_GOOGLE_CLIENT_ID` in the Cloudflare Pages **Preview** environment and `MARKET_GOOGLE_CLIENT_ID` on its Render API to the same public web client ID. Add the preview origin to `MARKET_PREVIEW_ORIGINS` on Render and point the Pages preview's `MARKET_API_ORIGIN` to that service. Redeploy after saving the values. Verify from the 3D mall's **Sign in** dialog and from the counter.

### Premium orders

The default prices are 99 INR for 30 days, 499 INR for six months, and 899 INR for one year. Render can override the longer plan prices with positive integer values in paise. The selected amount is saved with each request. Premium begins when staff select **Premium**, open the order, and confirm payment. The customer can see the reference, payment status, start, and expiry under **Your orders**. Existing Premium requests and lifetime access are carried forward. Older requests have no recorded creation date. A customer can buy a plan from **Your profile → Premium Market** without any past orders. Active Premium access applies an automatic 10% discount to merchandise after any coupon. Delivery fees and Premium plan purchases are excluded.

## 4. Verify checkout

Open `/market-api/health` on the Pages URL and check for `{"status":"ok"}`. Open the mall at `/` and the classic shop at `/store`. Add an item, sign in, and place a test order. Reload the page, sign in again, and verify the order appears under the customer account. Opening or refreshing the storefront makes no customer-account lookup. Staff can confirm payment from the operator panel. To test cash on delivery, configure a delivery zone before placing the order.

Staff sign in at `/admin-login` on the Pages URL using the username and password configured on Render. Keep both values on Render, and save the password in a password manager. Changing either value invalidates active staff sessions.
