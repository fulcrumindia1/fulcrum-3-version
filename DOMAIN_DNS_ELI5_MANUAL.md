# FULCRUM-INDIA 3.0 — ELI5 Domain, DNS & Custom URL Operations Manual

> **Live Custom URL:** `https://dev.fulcrumindia.online`
> **Domain Owner / Registrar:** Hostinger (`fulcrumindia.online`)
> **DNS & App Hosting:** Cloudflare Free (`$0/mo` DNS) + Cloudflare Workers (`fulcrum-3-version`)
> **Database, Auth & Storage:** Supabase (`Fulcrum-Beta`)
> **Transactional Emails:** Resend (`notify.fulcrumindia.online`)

---

## 1. The #1 Question (ELI5): Did We Transfer Our Domain Away From Hostinger?

**NO! You still 100% own `fulcrumindia.online` on Hostinger.**

We did **NOT** transfer the domain, did **NOT** buy it again, and did **NOT** move billing to Cloudflare.

Think of your domain like owning a **house**:

| Real-World Role | Who Handles It | What They Actually Do | What You Pay Them |
|---|---|---|---|
| **Land Registry (Registrar)** | **Hostinger** | Holds your legal ownership of `fulcrumindia.online`. You still renew your domain here once a year. | Normal Hostinger yearly renewal |
| **City GPS / Phonebook (DNS)** | **Cloudflare** | Tells every visitor's browser which server building to drive to when they type `dev.fulcrumindia.online`, `app.fulcrumindia.online`, or `fulcrumindia.online`. | **`$0` (Free Plan)** |
| **Your New FULCRUM 3.0 Building** | **Cloudflare Workers** (`fulcrum-3-version`) | Runs your React app, API (`/api/v1/*`), and 21-tool Hermes MCP gateway with free HTTPS. | Free tier / `$5/mo` at scale |
| **The Locked Filing Cabinet** | **Supabase** | Stores all users, profiles, Journey Spines, consultations, schemes, and private files. | Free / `$25/mo` Pro at scale |
| **The Postman (Emails)** | **Resend** | Sends password reset & signup verification emails from `notify.fulcrumindia.online`. | Free / standard Resend plan |

That is why Hostinger now shows:
> *"Your domain is registered with Hostinger, but DNS is managed elsewhere."*

**Translation:** Hostinger still holds your ownership deed — you simply told Hostinger to let **Cloudflare's faster phonebook** direct traffic!

---

## 2. Live Map of Every Address on `fulcrumindia.online` Today

Nothing old was broken or deleted. All 4 pieces work side-by-side:

| Address | Where It Goes | Cloudflare Cloud Color | Status |
|---|---|---|---|
| **`https://dev.fulcrumindia.online`** | **FULCRUM 3.0** (Cloudflare Worker `fulcrum-3-version`) | **Orange (Worker Route + Free HTTPS)** | **LIVE!** Your new platform |
| **`https://fulcrumindia.online`** & `www` | `216.198.79.1` (Your existing root website) | **Grey (`DNS only`)** | **Untouched** — still online |
| **`https://app.fulcrumindia.online`** | `187.126.114.81` (Your old Streamlit server) | **Grey (`DNS only`)** | **Untouched** — still online |
| **`notify.fulcrumindia.online`** (`resend._domainkey`, `rsend`, `send`, `_dmarc`) | **Resend** email servers | **Grey (`DNS only`)** | **Untouched** — emails still verified |

---

## 3. ELI5: Why Did We Turn Those Orange Clouds OFF (`DNS only`)?

Think of Cloudflare's **Orange Cloud (`Proxied`)** like putting a **Cloudflare security guard in a mask** in front of a door:

1. **Email Records (`rsend.notify`, `send.notify`, `resend._domainkey.notify`, `_dmarc`):**
   - Resend checks your DNS like a postman reading your real street address.
   - If Cloudflare puts a mask (Orange Cloud) over those email records, Resend cannot recognize its own address and **stops sending password reset emails**.
   - **Golden Rule:** Email DNS records (`MX`, `TXT`, `SPF`, `DKIM`, `DMARC`, and email `CNAME`s) must **ALWAYS stay Grey Cloud (`DNS only`)**.
2. **Existing Root Website (`fulcrumindia.online` → `216.198.79.1`):**
   - That host (Vercel) *already* runs its own HTTPS padlock and security guard.
   - Putting *two* guards in front of the same door causes them to bounce visitors back and forth (**`ERR_TOO_MANY_REDIRECTS`**).
3. **Old Streamlit Server (`app.fulcrumindia.online` → `187.126.114.81`):**
   - Streamlit relies on live WebSockets and its own server SSL. Keeping it Grey Cloud avoids breaking anything on the old server.
4. **Why `dev.fulcrumindia.online` DOES Get Full Cloudflare Protection:**
   - Because Cloudflare Workers *is* Cloudflare's own building! When you attached `dev.fulcrumindia.online` under `Workers & Pages → fulcrum-3-version → Domains`, Cloudflare automatically turned on its **global CDN, DDoS protection, and free auto-renewing HTTPS certificate** for `dev.fulcrumindia.online`.

---

## 4. Step-by-Step Replay of What We Just Did (Reusable Blueprint)

Keep this exact sequence if you ever connect a second domain in the future:

### Step 1 — Connect Your Already-Owned Domain to Cloudflare (`$0`)
1. In Cloudflare Dashboard, clicked **`Account home`** → **`+ Add`** → **`Existing domain`** *(never "Buy" or "Transfer")*.
2. Entered `fulcrumindia.online` → chose **Quick scan** → selected the **Free (`$0`)** plan.

### Step 2 — Verified Every DNS Record Before Switching Anything
1. Cloudflare's Quick Scan found 5 records (`app`, `@`, `www`, `_dmarc`, `google-site-verification`), but **missed the 3 Resend email records** from Hostinger.
2. Manually clicked **`+ Add record`** and copied all 3 missing Resend records from Hostinger:
   - `TXT` | `resend._domainkey.notify` | `p=MIGfMA0G...` *(pasted without outer `"` quotes to avoid Cloudflare's `Connection blocked` modal error)*
   - `CNAME` | `rsend.notify` | `rsend-apne1.forge.rmta.net` | **Grey cloud (`DNS only`)**
   - `CNAME` | `send.notify` | `send.forge.rmta.net` | **Grey cloud (`DNS only`)**
3. Flipped `app`, `fulcrumindia.online`, and `www` to **Grey cloud (`DNS only`)** so old sites wouldn't hit SSL loops.
4. Clicked **`Continue to activation`**.

### Step 3 — Pointed Hostinger's Nameservers to Cloudflare
1. Cloudflare assigned our domain two dedicated nameservers:
   - `danica.ns.cloudflare.com`
   - `robert.ns.cloudflare.com`
2. Opened **Hostinger → `DNS / Nameservers` → `Change Nameservers`**.
3. Replaced Hostinger's defaults (`aurora.dns-parking.com` and `nebula.dns-parking.com`) with `danica.ns.cloudflare.com` and `robert.ns.cloudflare.com` and clicked **Save**. *(Did NOT delete any Hostinger DNS rows — they remain saved as an emergency backup!)*
4. Clicked **`I updated my nameservers`** in Cloudflare and waited ~10 minutes until Cloudflare displayed:
   > **"Your domain is now protected by Cloudflare"**

### Step 4 — Bound `dev.fulcrumindia.online` to the Cloudflare Worker
1. Opened **Cloudflare → `Compute` → `Workers & Pages` → `fulcrum-3-version` → `Domains` tab**.
2. Clicked **`+ Add Domain`** → typed **`dev.fulcrumindia.online`** → clicked **`Add Domain`**.
3. Cloudflare automatically created the Worker DNS route and issued a free HTTPS certificate.
4. Opened **`https://dev.fulcrumindia.online`** → verified the clean landing page (`Get Started →` & `Sign In`) loaded with a valid HTTPS lock!

### Step 5 — Wired Auth Emails & Password Resets to `dev.fulcrumindia.online`
1. Updated [`wrangler.jsonc`](./wrangler.jsonc) so `APP_BASE_URL` = `"https://dev.fulcrumindia.online"`.
2. Updated [`src/worker/routes/auth.routes.ts`](./src/worker/routes/auth.routes.ts) so:
   - Password resets redirect to `https://dev.fulcrumindia.online/reset-password`
   - Signup verification links redirect to `https://dev.fulcrumindia.online/login`
3. Pushed to GitHub (`git push origin main`) so Cloudflare auto-deployed the updated `APP_BASE_URL` while keeping all 4 Secrets (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `HERMES_READ_KEY`) untouched via `"keep_vars": true`.
4. Added these URLs in **Supabase Dashboard → `Authentication` → `URL Configuration` → `Redirect URLs`**:
   - `https://dev.fulcrumindia.online/**`
   - `https://dev.fulcrumindia.online/reset-password`
   - `https://dev.fulcrumindia.online/login`

---

## 5. Important Settings Guide for the Cloudflare Dashboard Toggles You Saw

On the Cloudflare `Overview` page, you saw several extra switches. Here is the exact verdict for each:

| Cloudflare Setting | Recommended Setting | Why (ELI5) |
|---|---|---|
| **Bot Fight Mode** | **KEEP OFF** | Turning this ON can mistakenly block your **Hermes AI laptop** from calling `/api/v1/mcp/hermes`! |
| **Zero Trust (`Security` tab)** | **DO NOT SET UP** | Zero Trust puts a corporate login wall in front of the whole site; FULCRUM is a public entrepreneur platform with its own built-in auth. |
| **Development Mode** | **KEEP OFF** | Only for temporarily bypassing static caching during debugging; turns itself off automatically anyway. |
| **Client-side Security** | **OFF (Optional)** | Not required; our Worker already sends strict `CSP`, `HSTS`, `X-Frame-Options: DENY`, and `no-store` headers. |
| **Leaked Credentials Mitigation** | **Optional (Safe)** | Safe to leave OFF or turn ON; adds extra protection against stolen passwords. |
| **DNSSEC** | **Leave OFF for now** | Not needed today; turning it on incorrectly without matching Hostinger DS keys can break DNS. |

---

## 6. Future Playbook: Moving From `dev.fulcrumindia.online` → Final `fulcrumindia.online`

Whenever you are ready to retire the old root site and make FULCRUM 3.0 your main website at **`https://fulcrumindia.online`**:

1. **Cloudflare (`fulcrumindia.online → DNS → Records`):**
   - Delete the old `A` record for `fulcrumindia.online` (`216.198.79.1`) and `CNAME` for `www` (`fulcrumindia.online`).
   - *(Never touch `resend._domainkey.notify`, `rsend.notify`, `send.notify`, or `_dmarc`!)*
2. **Cloudflare Worker (`fulcrum-3-version → Domains` tab):**
   - Click **`+ Add Domain`** → add **`fulcrumindia.online`**.
   - Click **`+ Add Domain`** → add **`www.fulcrumindia.online`**.
3. **Code (`wrangler.jsonc`) + Push:**
   - Change `APP_BASE_URL` from `"https://dev.fulcrumindia.online"` → `"https://fulcrumindia.online"` and run `git push origin main`.
4. **Supabase (`Authentication → URL Configuration`):**
   - Set **Site URL** to `https://fulcrumindia.online`.
   - Add `https://fulcrumindia.online/**` and `https://www.fulcrumindia.online/**` to **Redirect URLs**.
5. **Optional (Retiring Old Streamlit `app.fulcrumindia.online`):**
   - In Cloudflare **`Rules → Redirect Rules`**, add a 301 redirect from `app.fulcrumindia.online/*` → `https://fulcrumindia.online/login` so old bookmarks land cleanly on FULCRUM 3.0!
6. **Hermes Laptop (`~/.hermes/config.yaml`):**
   - Update the MCP endpoint URL to `https://fulcrumindia.online/api/v1/mcp/hermes`.

---

## 7. Emergency 2-Minute Rollback ("How Do I Undo Everything?")

Because we **never deleted** your old DNS records inside Hostinger, reverting 100% back to how things were before takes **2 minutes**:

1. Log in to **Hostinger** → **`fulcrumindia.online` → `DNS / Nameservers`**.
2. Click **`Change Nameservers`**.
3. Choose **"Use Hostinger nameservers"** (`aurora.dns-parking.com` / `nebula.dns-parking.com`) → click **Save**.

Within ~15–30 minutes, Hostinger takes DNS control back with all your original records intact.

---

## 8. Quick Day-to-Day Cheat Sheet (Where Do I Go For What?)

- **Renew domain once a year:** **Hostinger** (`hpanel.hostinger.com`)
- **Add/edit a subdomain or DNS record:** **Cloudflare** (`fulcrumindia.online → DNS → Records`) — *never Hostinger while Cloudflare nameservers are active!*
- **Add/update app Secrets (`SUPABASE_*`, `HERMES_READ_KEY`):** **Cloudflare** (`Workers & Pages → fulcrum-3-version → Settings → Variables and secrets`)
- **Deploy code updates:** Run `git push origin main` from `fulcrum-3\`
- **Update Password Reset / Redirect URLs:** **Supabase** (`Authentication → URL Configuration`)
