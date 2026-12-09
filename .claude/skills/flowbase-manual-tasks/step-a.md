# Step A. PC setup and helpers (copy into the instructions)

Every action below starts with **Where:**. "Browser" means a web page (menu path with → between clicks). "PowerShell (any folder)" means a Windows PowerShell window wherever it is. "PowerShell (Flowbase folder)" means the window must first be in `C:\Coding-Projects\Flowbase-Repo\Flowbase` (A2). Grey boxes are exactly what you paste. If you see red text instead of the "You should see" result, stop and paste the red lines into the project (they never hold a secret unless you typed one into a command).

**A1. Open PowerShell.** Where: Windows. Press the Windows key, type `PowerShell`, click **Windows PowerShell** (not ISE, not Run as administrator). The line `PS C:\Users\<you>>` is the prompt. Paste with Ctrl+V or right-click, then Enter. Keep the window open for the whole issue: closing it erases the secrets you loaded, which is intended.

**A2. Go to the Flowbase folder and update it.** Where: PowerShell (any folder).

```
cd C:\Coding-Projects\Flowbase-Repo\Flowbase
git switch main
git pull
```

You should see the prompt change to `PS C:\Coding-Projects\Flowbase-Repo\Flowbase>`, then `Already up to date.` or a list of changed files. If git mentions local changes or a conflict, stop and paste the message into the project.

**A3. Node and packages.** Where: PowerShell (Flowbase folder).

```
node -v
npm ci
```

You should see `v22.` (the version in `package.json` `engines`), then after 1 to 3 minutes `added … packages`. Yellow warnings are fine. Another major version: install that Node from nodejs.org (Windows Installer .msi), reopen PowerShell, repeat A2.

**A4. Wrangler sign-in.** Where: PowerShell (Flowbase folder).

```
npx wrangler login
npx wrangler whoami
```

A Cloudflare tab opens: sign in, click Allow. You should see `Successfully logged in`, then a table with account id `198f242b0d80d010bf3ba7a2b2b351c2`.

**A5. Safe secret helper.** Where: PowerShell (any folder). Paste once into each new window. It stops secrets landing in PowerShell's history file.

```
function Set-Secret($Name) { $s = Read-Host "Paste $Name" -AsSecureString; Set-Item "env:$Name" ([System.Net.NetworkCredential]::new('', $s).Password) }
```

Nothing prints. Later, `Set-Secret SOME_NAME` shows `Paste SOME_NAME:`; paste the value (shows as `****`), press Enter.

**A6. Make a random token.** Where: PowerShell (any folder).

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

You should see one line of 64 letters and digits. Copy it into your password manager with a note saying what it is for.

**A7. Set a Worker secret.** Where: PowerShell (Flowbase folder). Replace `NAME`:

```
npx wrangler secret put NAME --env production
```

At `Enter a secret value:` paste the value (it may not show), press Enter. You should see `Success! Uploaded secret NAME`. To list names: `npx wrangler secret list --env production`.

**A8. Set an ops repo secret.** Where: Browser, signed in to GitHub as `seethesy`. github.com/seethesy/flowbase-ops → **Settings** (gear tab) → left menu **Secrets and variables** → **Actions**. Existing name: pencil icon → paste into Value → **Update secret**. New name: green **New repository secret** → type the Name exactly → paste the Secret → **Add secret**.

**A9. Run an ops workflow.** Where: Browser. github.com/seethesy/flowbase-ops → **Actions** → left list, pick the workflow ("Nightly Flowbase backup" or "Flowbase lead collector") → **Run workflow** → branch `main` → green **Run workflow**. Refresh after a few seconds: yellow dot = running, green check = passed, red X = failed. On red: click the row → the red job → the red step, copy the error lines into the project.

**A10. Tools some issues need.** Where: PowerShell (any folder). Paste, accept with `Y`, then close and reopen PowerShell.

- Backups: `winget install --id FiloSottile.age` and `winget install --id Amazon.AWSCLI`.
- Restore tests: PostgreSQL 17 command-line tools for `pg_restore`: postgresql.org/download/windows → Download the installer, version 17 → on Select Components untick everything except **Command Line Tools**. They land in `C:\Program Files\PostgreSQL\17\bin`.

**A11. Closing an issue in Linear.** Where: Browser, linear.app/sybertechlabs → open the issue → add a comment with the date and pass/fail (names only, never values) → set Status to **Done**. Jira stays read-only.
