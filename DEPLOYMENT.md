# Going live — deployment guide (installable PWA)

This takes the working apps online so mentors can install the app on their
phones and use it for check-in / check-out. Everything below is free.

There are **4 parts**. Do them in order. I've pre-filled every value you need to
paste — you never have to invent anything.

> 🔒 **Keep these secret** (they're already kept out of git for you): the two
> `SESSION_SECRET` values. Only paste them where this guide says.

---

## Your values (copy-paste bank)

| Name | Value |
|---|---|
| `CIPHER_BACKEND_URL` | `https://script.google.com/macros/s/AKfycbyiYRCQtcv9KiqIKGbaWdLnl15rG137tawWHN3wNayzmGM3S9k9SV3uMLqJ8OKljNCQjw/exec` |
| `ADMIN_EMAIL` | `admin@cipherschools.com` |
| `ADMIN_PASSWORD` | `Cipher@12` |
| `SESSION_SECRET` (mentor app) | `548f2f175390c3a183fb9ee8ac8ad2ea6353a8a2f79caf6565ea67ab12c1844c` |
| `SESSION_SECRET` (admin app) | `e29c80aba61d2ea37bc49ebb1d44da8ee83fd38eecdec635d4d02ed2ad2726cc` |

> **`SESSION_SECRET`** signs the login cookies so they can't be forged. Use a
> **different** value for each app (the two above). Keep them private. You can
> regenerate anytime with `openssl rand -hex 32` — changing it just logs everyone
> out once.

---

## Part 1 — Update your backend

1. Open your Sheet → **Extensions ▸ Apps Script**.
2. Open **`Code.gs`**, select all, delete, and paste in the newest **Code.gs**.
   (Latest version adds the mentor-reported class count and fixes the reports-hours
   calculation when an admin corrects a record.) **💾 Save.**
3. *(Optional, for the pilot reset)* Add a new file: **＋ ▸ Script**, name it
   `PilotReset`, and paste in **`PilotReset.gs`**. **💾 Save.** You only run this
   when you want to wipe test data (see the pilot-reset steps I sent separately).
4. **Deploy ▸ Manage deployments ▸ ✏️ pencil ▸ Version: New version ▸ Deploy.**
   (Same URL as always.)

A `classes_reported` column is added to your Attendance tab automatically the
first time a mentor checks in after this update — nothing to set up by hand.

---

## Part 2 — Put the code on GitHub

If it's already on GitHub, just make sure your latest code is pushed, and skip to Part 3.

Easiest way (no command line): **GitHub Desktop**.
1. Install from **https://desktop.github.com** and sign in.
2. **File ▸ Add Local Repository** → choose the `cipher-attendance-system` folder.
3. If prompted "create a repository," do it. Then **Publish repository** →
   name it, choose **Private**, Publish.
4. Whenever you change code later: type a summary, **Commit**, then **Push origin**.

> The `.gitignore` already keeps secrets (`.env.local`) and junk (`node_modules`)
> out of GitHub automatically.

---

## Part 3 — Deploy the MENTOR app on Vercel

1. Go to **https://vercel.com** → **Sign Up** → **Continue with GitHub** (one click).
2. **Add New… ▸ Project** → find your `cipher-attendance-system` repo → **Import**.
3. Configure:
   - **Root Directory:** click **Edit** → choose **`mentor-app`**.
   - **Framework Preset:** Next.js (auto-detected).
   - Expand **Environment Variables** and add these (Name → Value), from the bank above:
     - `CIPHER_BACKEND_URL`
     - `SESSION_SECRET`  (use the **mentor app** value from the bank)
4. Click **Deploy**. Wait ~2 minutes.
5. Copy the live URL it gives you (e.g. `https://cipher-mentor-xxxx.vercel.app`).
   **This is your mentor app URL — save it.**

> If the build fails mentioning a missing `@cipher/shared`: in the project's
> **Settings ▸ General**, turn ON **"Include files outside the root directory
> in the Build Step"**, then **Redeploy**. (This lets the app see the shared code.)

---

## Part 4 — Deploy the ADMIN app on Vercel

Same steps, second project:
1. **Add New… ▸ Project** → same repo → **Import** again.
2. **Root Directory:** **`admin-app`**.
3. Environment Variables:
   - `CIPHER_BACKEND_URL`
   - `ADMIN_EMAIL`
   - `ADMIN_PASSWORD`
   - `SESSION_SECRET`  (use the **admin app** value from the bank)
4. **Deploy** → copy the admin URL (e.g. `https://cipher-admin-xxxx.vercel.app`).

You now have two live URLs: one for mentors (phone), one for you (admin, desktop).

---

## Trying it on your phone
1. Open your **mentor app URL** in the phone's browser (Chrome on Android, Safari on iOS).
2. Log in with a mentor account you created in the admin dashboard.
3. **Install:** Android shows an "Install the app" button; iOS → Share ▸ **Add to Home Screen**.
4. **Open the app from the new home-screen icon.**
5. Try a real check-in with the camera. 🎉

---

## Notes & limits (so nothing surprises you)
- **First load after idle is slow** (~10–15s): that's Google Apps Script waking
  up from cold. Normal, and it's snappy afterwards. (The keep-warm workflow keeps
  it fast during working hours.)
- **Passwords are internal-grade** (admin in env, mentors hashed in the Sheet,
  login cookies signed). Good enough for internal use; a production rebuild would
  harden this further.
