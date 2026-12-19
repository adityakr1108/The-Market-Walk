# Send customer emails from Gmail

The Market Walk can send password resets, welcome emails, and order confirmations through Google Apps Script over HTTPS on Render Free. Sign in to Apps Script with the Gmail account you want to send from. The script sends from that account when deployed to execute as its owner. No Gmail password or app password is needed.

## 1. Create the Apps Script web app

1. Open [Google Apps Script](https://script.google.com/home/projects/create) while signed in to the sending Gmail account.
2. Name the project **The Market Walk password recovery**. Replace the contents of **Code.gs** with [gmail-recovery-relay.gs](gmail-recovery-relay.gs) and save.
3. Generate one shared secret locally in PowerShell. Copy the output into a password manager.

```powershell
$marketRelayBytes = [byte[]]::new(32)
[Security.Cryptography.RandomNumberGenerator]::Fill($marketRelayBytes)
[Convert]::ToHexString($marketRelayBytes).ToLowerInvariant()
```

4. In Apps Script, open **Project Settings → Script properties → Add script property**.

   | Property | Value |
   | --- | --- |
   | `RECOVERY_RELAY_SECRET` | The shared secret you just generated |
   | `RECOVERY_PUBLIC_ORIGIN` | `https://the-market-walk.pages.dev`, without a trailing slash |

5. Choose **Deploy → New deployment → Web app**. Set **Execute as** to **Me** and **Who has access** to **Anyone**, so Render can call it without a Google sign-in. Approve Gmail sending access when Google prompts. Copy the deployed web-app URL ending in `/exec`. The script requires a signed request before it can send a message. [Google Apps Script web apps](https://developers.google.com/apps-script/guides/web)

## 2. Configure Render

In **The-Market-Walk → Environment**, set these variables.

| Render variable | Value |
| --- | --- |
| `MARKET_GOOGLE_SCRIPT_URL` | The web-app URL ending in `/exec` |
| `MARKET_GOOGLE_SCRIPT_SECRET` | The exact value of `RECOVERY_RELAY_SECRET` |
| `MARKET_PUBLIC_ORIGIN` | `https://the-market-walk.pages.dev`, matching the script property |

Merge the backend change and deploy the updated Render service. This integration uses the existing Cloudflare Pages frontend. When either Google relay variable is present, the backend uses the Google configuration. Remove both Google variables to return to Resend if the Resend variables are still configured.

## 3. Update an existing deployment

If your Gmail password resets already work, paste the updated script into the existing `Code.gs` file. Select **Deploy → Manage deployments → Edit → New version → Deploy**. Keep the current deployment URL and script properties. Then deploy the updated Go backend. [Update Apps Script deployments](https://developers.google.com/apps-script/concepts/deployments)

All three messages use the shared Market Walk HTML layout with a plain-text fallback. The welcome email is sent after a new account is created. The confirmation is sent after a new order is placed. Older accounts and orders are not backfilled, and repeated checkout requests for the same order do not send another confirmation. A failed email does not undo registration or checkout. Check Render logs for failed sends and the Gmail Sent folder for the welcome and order confirmation subjects.

## 4. Test from the storefront

1. Use a registered customer email you control. Open [Customer sign-in](https://the-market-walk.pages.dev/profile), select **Forgot password?**, and submit that email.
2. Check that the email came from your Gmail address. Open the reset link within 30 minutes, change the password, and sign in again.
3. If the email is missing, check **Apps Script → Executions** and search Render Logs for `could not send customer password reset`. A successful form submission gives a generic confirmation for both registered and unregistered addresses. Wait at least one minute between requests for the same account.

Google applies recipient quotas to Apps Script. The relay reports `mail_quota` in Render Logs when Google’s remaining daily recipient quota is exhausted. [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas)
