# CUDMAZE Phase 1 — Setup Guide for Beginners

Take your time. Do the parts **in order**. Each step says **what to click**, **what you will see**, and **how to know it worked**.
Tick the boxes as you go. Cloudflare and Google sometimes rename buttons a little — if a name is slightly different, pick the closest one.

**How long it takes:** Parts 1–4 (the website works): about 30–40 minutes.
Parts 5–7 (sign-in with Google / phone): optional, can be done later, about 20–60 minutes each.

> **Good news:** after Part 4 your new CUDMAZE is live and everyone can browse, search and view listings.
> Signing in (Parts 5 and 6) is extra. You can skip it and still continue to Phase 2 if you want.

---

## What you need before starting

- [ ] The file `cudmaze-phase1.zip` I gave you (downloaded on your computer)
- [ ] Your computer with **VS Code** (the same one you always use for your projects)
- [ ] Your Cloudflare login (the account where CUDMAZE lives)
- [ ] 30 quiet minutes

---

## PART 1 — Put the new files on your computer

**Goal:** get the new CUDMAZE code into a folder you can open in VS Code.

1. Find `cudmaze-phase1.zip` (usually in your **Downloads** folder).
2. **Right-click** it → **Extract All…** (Windows) or just **double-click** it (Mac).
3. You will get a folder called **`cudmaze`**. Move it somewhere easy, like your Desktop or Documents.
   *(This folder already remembers your GitHub connection, so you do not need to set that up again.)*
4. Open **VS Code** → top menu **File → Open Folder…** → pick that **`cudmaze`** folder → **Select Folder**.
5. If VS Code asks **"Do you trust the authors?"** click **Yes, I trust the authors**.

**You should see:** on the left, a list of files and folders such as `index.html`, `functions`, `js`, `css`, `migrations`, `database-setup`.

---

## PART 2 — Send the files to GitHub (so Cloudflare can publish them)

**Goal:** upload the new code. Cloudflare will then build the new website by itself.

1. In VS Code, click the **Source Control icon** on the left bar (it looks like three dots connected by lines — a branch). It may show a **number badge** like `200+`. That is normal — it means "many files changed".
2. In the box at the top that says **Message**, type exactly:
   `CUDMAZE Phase 1`
3. Click the big blue **Commit** button.
   - If VS Code asks *"There are no staged changes, would you like to stage all?"* → click **Yes**.
4. The button now says **Sync Changes** (or **Publish Branch**). Click it. If a small box asks *"This action will pull and push commits…"* click **OK**.
   - Your computer uses an SSH key for GitHub, same as your other projects, so it should just work.

**You should see:** the number badge disappears and the button goes away.
**Double-check:** open your CUDMAZE repository page on **github.com** — you should see a new commit named **"CUDMAZE Phase 1"** at the top.

> ❗ **If it says "push failed" / "permission denied":** do exactly what you do when you update your other websites (CUDFIRM etc.). The same GitHub connection is used.

---

## PART 3 — Set up the database (3 small copy-and-paste jobs)

**Goal:** give CUDMAZE its new "filing cabinets" (tables) and put your 52 products in them.
You do this **once**. You will paste **5 small files**, one at a time, **in order**.

### 3.1 Open your database

1. Go to **dash.cloudflare.com** and log in.
2. On the left menu click **Storage & databases** → **D1 SQL database**.
3. You will see your database named **`cudmaze-db`**. Click it.
4. At the top, click the tab **Console**.

**You should see:** a big empty box where you can type, and a **Execute** button underneath.

### 3.2 The "paste routine" (you will repeat it 5 times)

For each file in the list below:

1. In VS Code, in the left file list, open the folder **`database-setup`**.
2. Click the file (for example `STEP-1-create-tables.sql`) to open it.
3. Click inside the file text → press **Ctrl + A** (Mac: **Cmd + A**) to select everything → **Ctrl + C** (Mac: **Cmd + C**) to copy.
4. Go to the Cloudflare **Console** box. **Click inside it**, press **Ctrl + A** then **Delete** (to clear anything old), then **Ctrl + V** (Mac: **Cmd + V**) to paste.
5. Click **Execute**.
6. Wait. You should see a green **success** message (something like *"Executed … queries"*). **Wait for it to finish before you do the next file.**

### 3.3 The 5 files — in THIS order

| Order | File name | What it does |
|---|---|---|
| 1st | `STEP-1-create-tables.sql` | Builds the empty tables |
| 2nd | `STEP-2-add-categories.sql` | Adds the 17 categories (Electronics, Fashion, Services…) |
| 3rd | `STEP-3A-add-your-products-part-1-of-3.sql` | Adds your shops + first products |
| 4th | `STEP-3B-add-your-products-part-2-of-3.sql` | More products |
| 5th | `STEP-3C-add-your-products-part-3-of-3.sql` | Last products |

> ✅ It is **safe to run a file twice** by accident. It will not make duplicates.
> ⚠️ **Never skip** a file, and keep the order.

### 3.4 Check that it worked

1. In the Console box, clear it and type exactly this:
   ```
   SELECT COUNT(*) FROM listings;
   ```
2. Click **Execute**.

**You should see:** a result showing the number **52**.
If you see 52 → ✅ **database done.**

> ❗ **If you see "no such table":** you skipped STEP-1 or it did not finish. Run STEP-1 again, then the others.
> ❗ **If you see a number smaller than 52:** run the three STEP-3 files again (in order).
> ❗ **If an error mentions "syntax" or "unterminated":** the copy was cut short. Select all in VS Code again (Ctrl+A) and re-copy, then paste again.

---

## PART 4 — Check that Cloudflare published the new website

**Goal:** see your new CUDMAZE live.

1. In Cloudflare, left menu: **Workers & Pages** → click your **CUDMAZE** project.
2. Click the **Deployments** tab.
3. At the top is your newest deployment (it says **CUDMAZE Phase 1** or similar).
   - **Building…** → wait 1–2 minutes and refresh the page.
   - **Success** (green) → perfect, go to step 4.
   - **Failed** (red) → see the Troubleshooting table at the bottom.
4. Open your website address (it ends with **.pages.dev**, for example `cudmaze.pages.dev`).
   **Tip:** if you still see the *old* look, hold **Ctrl + Shift + R** (Mac: **Cmd + Shift + R**) to force a fresh load.

**You should see:** a **dark green banner** saying **"Possibilities live here."**, a search bar, colourful tiles (Skills & Talents, Rentals…), and your products. On a phone, a **bottom bar** with Home, Explore, a round **+** button, Chats, Profile.

### Quick "is it working?" test (2 minutes)

- [ ] Type **charger** in the search bar → you see the *33W Fast Charger*.
- [ ] Tap/click that product → a page opens with a green **Order on WhatsApp** button.
- [ ] Tap **Explore** → products load, more appear as you scroll down.
- [ ] Click the **moon** icon → dark mode.
- [ ] Press the **+** button (phone) or **Create** (computer) → a menu with 8 choices.

If these all work → ✅ **Your website is live. Phase 1 is activated.**
It is normal that **Sign in** shows *"not configured yet"* — that is Parts 5 and 6.

### If the products do NOT appear (the page shows an error about the database)

Your project may have lost its link to the database. Fix it:

1. **Workers & Pages** → your CUDMAZE project → **Settings** tab.
2. Find **Bindings** → look for a **D1 database** line.
3. If it is missing: click **Add** → **D1 database** → **Variable name:** type `DB` (capital letters, exactly) → **D1 database:** choose `cudmaze-db` → **Save**.
4. Go to **Deployments** → on the newest one click the **⋯** (three dots) → **Retry deployment**. Wait for Success. Refresh the website.

---

## PART 5 (optional) — "Continue with Google" sign-in

Do this when you are ready for people to sign in. It is free.
You will do **three things**: create a Google "app", copy two secret codes, and paste them into Cloudflare.

### 5.1 Create the Google app

1. Go to **console.cloud.google.com** and sign in with your Google account.
2. At the very top, click the **project dropdown** (next to the Google Cloud logo) → **New Project**.
   Name: `CUDMAZE` → **Create**. Wait a few seconds, then make sure **CUDMAZE** is the selected project at the top.
3. Open the left menu (☰) → **APIs & Services** → **OAuth consent screen**
   (Google may call this **Google Auth Platform** — same thing).
4. Click **Get started** (or **Configure consent screen**) and fill in:
   - **App name:** `CUDMAZE`
   - **User support email:** your email
   - **Audience / User type:** choose **External**
   - **Contact email:** your email
   - Agree to the policy → **Create / Save**.
5. **Make it available to everyone:** in the same area, find **Audience** (or **Publishing status**) → click **Publish app** → confirm.
   *(If you skip this, only people you add as "test users" can sign in.)*

### 5.2 Create the secret codes

1. Left menu → **APIs & Services** → **Credentials** (or in Google Auth Platform: **Clients**).
2. Click **+ Create credentials** → **OAuth client ID** (or **Create client**).
3. **Application type:** choose **Web application**. Name: `CUDMAZE website`.
4. Find **Authorised redirect URIs** → click **+ Add URI** → paste your address like this (use **your own** address, and keep the ending exactly):
   ```
   https://cudmaze.pages.dev/api/auth/google/callback
   ```
   *(If you later get a custom domain, come back and add one more line with that domain.)*
5. Click **Create**.
6. A box appears showing **Client ID** and **Client secret**. Keep this box open (or click **Download JSON**). You need both.

### 5.3 Paste them into Cloudflare

1. Cloudflare → **Workers & Pages** → CUDMAZE → **Settings** → **Variables and Secrets** → **+ Add**.
2. Add the first one:
   - **Type:** Text
   - **Variable name:** `GOOGLE_CLIENT_ID`
   - **Value:** paste the Client ID → **Save** (or **Deploy**)
3. Add the second one:
   - **Type:** **Secret**
   - **Variable name:** `GOOGLE_CLIENT_SECRET`
   - **Value:** paste the Client secret → **Save**
4. **Important:** variables only work on a **new** deployment. Go to **Deployments** → newest one → **⋯** → **Retry deployment** → wait for **Success**.

### 5.4 Test it

1. Open your website → click **Sign in**.
2. You should now see a white **Continue with Google** button (before, it said "not configured").
3. Click it → pick your Google account → you return to CUDMAZE, signed in, on your Profile page. ✅

> ❗ **"redirect_uri_mismatch" error from Google:** the address you pasted in 5.2 step 4 does not match your site exactly. Check for typos, `https://`, and that it ends in `/api/auth/google/callback`.
> ❗ **"Access blocked / app not verified / not allowed":** you did not **Publish app** (5.1 step 5), or you are not a test user.

---

## PART 6 (optional) — Sign in with phone number (SMS code)

This needs a company that sends text messages. **It costs a little money per SMS.** Pick **one** option.

> **Honest tip:** in Nigeria, SMS "sender names" need approval, which can take **days**. Start the approval early, and do not worry if it is not ready the same day. The website keeps working without it.

### Option A — Termii (Nigerian, usually cheaper for Nigerian numbers)

1. Go to **termii.com** → create an account and complete their verification.
2. In your Termii dashboard, find **API Key** and copy it.
3. Find **Sender ID** → **Request a Sender ID** (for example `CUDMAZE`) and wait for approval. Write down the approved name.
4. Find your account's **Base URL** (shown in their API docs/dashboard, for example `https://api.ng.termii.com` — use the one *your* account shows).
5. Make a long random secret: open any **password generator**, make a **40-character** password, copy it. (This protects the codes. Never share it.)
6. In Cloudflare → CUDMAZE → **Settings → Variables and Secrets → + Add**, add these one at a time:

   | Variable name | Type | Value |
   |---|---|---|
   | `OTP_PROVIDER` | Text | `termii` |
   | `TERMII_API_KEY` | **Secret** | your Termii API key |
   | `TERMII_SENDER_ID` | Text | your approved sender name |
   | `TERMII_BASE_URL` | Text | your account's base URL |
   | `AUTH_SECRET` | **Secret** | the 40-character secret from step 5 |

7. **Deployments → ⋯ → Retry deployment** → wait for **Success**.

### Option B — Twilio Verify (works worldwide)

1. Go to **twilio.com** → create an account → in the Console find **Verify** → **Services** → **Create new** → name it `CUDMAZE`.
2. Copy: **Account SID**, **Auth Token** (Console home), and the **Verify Service SID** (starts with `VA`).
3. Add in Cloudflare (same place as above):

   | Variable name | Type | Value |
   |---|---|---|
   | `OTP_PROVIDER` | Text | `twilio` |
   | `TWILIO_ACCOUNT_SID` | Text | your Account SID |
   | `TWILIO_AUTH_TOKEN` | **Secret** | your Auth Token |
   | `TWILIO_VERIFY_SERVICE_SID` | Text | your Verify Service SID |

4. **Deployments → ⋯ → Retry deployment.**
   *(A free Twilio trial can only text numbers you have verified in Twilio. Upgrade to text everyone.)*

### Test it

1. Website → **Sign in** → type your phone number (like `0803 123 4567`) → **Send code**.
2. You get an SMS with 6 digits → type them → **Verify & continue**. You land on your Profile. ✅

> ❗ **"Phone sign-in is not configured yet":** a variable is missing or misspelled, or you did not **Retry deployment** afterwards. Variable names are **exact** (capital letters, underscores).
> ❗ **"We could not send the code":** the sender name is not approved yet, the API key is wrong, or your SMS balance is empty.

---

## PART 7 (optional) — Make yourself the boss (administrator)

Only do this **after** you have signed in at least once (Part 5 or 6). This tells the system that *you* are the owner.

1. Cloudflare → **Storage & databases → D1 → cudmaze-db → Console**.
2. If you signed in with **Google**, type this (put **your own email** inside the quotes):
   ```
   UPDATE accounts SET role='admin' WHERE email='you@gmail.com';
   ```
   If you signed in with **phone**, type this (use the full international format, **+234**, no spaces, no leading 0):
   ```
   UPDATE accounts SET role='admin' WHERE phone='+2348031234567';
   ```
3. Click **Execute**. A message says **1 row changed** (or similar). ✅

*(The admin dashboard itself arrives in a later phase. This just reserves the power for you.)*

---

## Troubleshooting (find your problem, follow the fix)

| What you see | What to do |
|---|---|
| Deployment says **Failed** (red) | Click it → **View build log** → copy the last 15 lines and send them to me. |
| Website still looks **old** | Hold **Ctrl + Shift + R** (Mac **Cmd + Shift + R**). Still old? Check **Deployments** shows **Success** for *CUDMAZE Phase 1*. |
| Products missing / database error | Do the **"If the products do NOT appear"** box in Part 4. Then re-check Part 3.4 shows **52**. |
| VS Code shows nothing to commit | The folder you opened might not be the new **cudmaze** folder. Re-do Part 1 step 4. |
| "Sign in" says **not configured** | Normal until Part 5 / 6. After adding variables, you **must** **Retry deployment**. |
| I pasted a variable wrong | Settings → Variables and Secrets → click the **pencil/edit** next to it → fix → Save → **Retry deployment**. |
| Anything else | Take a **screenshot** of what you see (and of any red error) and send it to me. |

---

## Words you might wonder about (in plain language)

- **Deploy / deployment:** Cloudflare taking your files and turning them into the live website.
- **Database (D1):** a digital filing cabinet that holds products, shops and accounts.
- **Table:** one drawer in that cabinet (e.g. "listings").
- **Console:** a box where you give the database instructions.
- **Variable / Secret:** a setting you give your website. A *Secret* is hidden after you save it, so nobody can read it.
- **Retry deployment:** "rebuild the website so it notices my new settings."

---

*The technical version of this guide (for developers) is in `DEPLOY-REFERENCE.md`.*
