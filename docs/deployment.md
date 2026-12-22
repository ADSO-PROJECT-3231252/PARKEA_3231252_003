# Deployment Guide (Azure)

This guide explains how PARKEA is published on the internet and how to publish a new version. Run every command in **Git Bash** unless a step says otherwise.

## Live URLs

| Part | URL |
|---|---|
| Web app (frontend) | https://parkea-web-sena-gcf8d5ggfcdncyam.chilecentral-01.azurewebsites.net |
| API (backend) | https://parkea-api-sena-c2bjcbhqg7f3epfz.chilecentral-01.azurewebsites.net/api |
| Health check | https://parkea-api-sena-c2bjcbhqg7f3epfz.chilecentral-01.azurewebsites.net/api/health |

## How it is built

All the resources live in the **Azure for Students** subscription, in the resource group `parkea-rg`, region **Chile Central**.

| Resource | Name | Plan | What it does |
|---|---|---|---|
| Azure Database for MySQL (flexible server) | `parkea-db-sena` | Burstable B1ms, 20 GiB, MySQL 8.4 | Database `parkea_db` (utf8mb4) |
| App Service plan | `parkea-plan` | Free F1, Linux | Runs both apps below |
| App Service (web app) | `parkea-api-sena` | Node 22 LTS | Backend (Express API) |
| App Service (web app) | `parkea-web-sena` | Node 22 LTS | Frontend (React build served by `server.cjs`, with security headers) |

Notes:

- The subscription only allows these regions: North Central US, West US, Canada Central, Chile Central and France Central. The MySQL server could not be created in North Central US, so everything was created in Chile Central, the closest allowed region to Colombia.
- Azure Static Web Apps is not available in any of the allowed regions, so the frontend runs as a second web app on the same free plan.
- **Azure is not connected to GitHub.** Pushing to a branch does not change the live site. The site only changes when someone runs the deploy steps below.

## What runs where

- The live site runs the code of the branch that was last deployed. For Sprint 5 that is `integration/sprint-5` (version `v0.5`), deployed on December 20, 2026. It is the same code as `main` and `develop`.
- App changes follow the normal flow: personal branch, PR to `frontend` or `backend`, review, merge. To publish them, merge `frontend` and `backend` into the branch you deploy from, then deploy.
- Changes for the hosted version follow the same flow. The encrypted database connection of `backend/src/config/config.js` is in `backend` too (#380): it is only used when `NODE_ENV` is `production`. A fix made directly in `develop` or in an integration branch goes back to its area branch through a pull request in the same sprint.
- The version of each release (#508): before the integration of a sprint, write it in both `package.json` and their `package-lock.json`, with a pull request to `backend` and another to `frontend`. In each folder run, for example for Sprint 5, `npm version 0.5.0 --no-git-tag-version`: it changes both files and makes no commit or tag. The footer of the site shows it with the name of the release, the same as its tag on `main` (`0.5.0` is `v0.5`, and a later fix `0.5.1` is `v0.5.1`), so after a deploy anyone can tell which release is live. A fix released later, such as `v0.5.1`, first changes the version the same way (`npm version 0.5.1 --no-git-tag-version`) in both folders, also when the fix changes only one of them, so the footer and the tag say the same.

## Prerequisites

1. Access to the Azure subscription that owns `parkea-rg`.
2. Node 22.13 or a later 22, or Node 24 or newer, and the repository cloned, with `npm ci` run in `backend` and `frontend`.
3. Azure CLI. Install it from PowerShell:

   ```
   winget install -e --id Microsoft.AzureCLI
   ```

   Then close VS Code completely and open it again, and check it in Git Bash:

   ```
   az version
   ```

4. Sign in (a window or the browser opens; pick the account of the subscription, then choose **Azure for Students**):

   ```
   az login
   ```

   If the sign-in window never appears, use `az login --use-device-code`.

## Environment variables

They are set in the Azure portal: web app, **Settings > Environment variables > App settings**. Values are never stored in the repository.

After adding or editing a variable, click **Apply** in the small panel and then **Apply** again at the bottom of the list, and confirm. If the second Apply is skipped, the change is not saved.

### Backend (`parkea-api-sena`)

| Name | Value |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | `mysql://parkeaadmin:<password>@parkea-db-sena.mysql.database.azure.com:3306/parkea_db` |
| `JWT_SECRET` | A random value of at least 32 characters, different from any local one. Without it, with a shorter one or with the example value of `.env.example`, the API does not start (#378) |
| `JWT_EXPIRES_IN` | `1h` |
| `FRONTEND_URL` | The web app URL, with `https://` and without a trailing `/` |
| `MAILTRAP_HOST` | `smtp.resend.com` (see [Email (Resend)](#email-resend)) |
| `MAILTRAP_PORT` | `587` |
| `MAILTRAP_USER` | `resend` |
| `MAILTRAP_PASS` | The Resend API key. It exists only here. |
| `MAIL_FROM` | `no-reply@parkeaweb.me` |
| `SCM_DO_BUILD_DURING_DEPLOYMENT` | `true` (Azure runs `npm install` on Linux; required by `bcrypt`) |

Do not set `PORT`; Azure provides it.

To create a new `JWT_SECRET`:

```
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### Frontend (`parkea-web-sena`)

The API address is written into the build, from the file `frontend/.env.production.local` on the computer that builds it. That file is ignored by Git.

| Name | Value |
|---|---|
| `API_URL` | The same address as `VITE_API_URL` in the build: the API URL, ending in `/api` |

`server.cjs` uses `API_URL` in the `Content-Security-Policy`, so the pages can only call that API. Without it the site still works, but the pages may call any `https://` address, and the log says `API_URL is not set`.

The web app has this **startup command** (Settings > Configuration > General settings):

```
pm2 start /home/site/wwwroot/server.cjs --no-daemon
```

`server.cjs` lives in `frontend/public`, and every build copies it into `dist`, so it is always in the zip. It serves the site (#302):

- It returns `index.html` for any route, so reloading a page like `/zones` works. A file that does not exist answers 404.
- It adds the security headers that `pm2 serve` did not send: `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Strict-Transport-Security`, `Cross-Origin-Opener-Policy` and `Permissions-Policy`.
- The policy allows the files of the build, the fonts of Google, the map tiles of OpenStreetMap and the API. If a page starts using another site (a new map, font or service), add it to `contentSecurityPolicy` in `server.cjs`, or the browser blocks it.
- It only uses Node, so the zip needs no `npm install`.
- pm2 starts it again in a few seconds if it ever stops, so the site does not stay down until Azure restarts the web app.

To check it on your computer before deploying, run `npm run build` in `frontend`, then run it from `frontend/dist` and open `http://localhost:8080`:

```
node server.cjs
```

The pages and their headers can be checked like that. Signing in from there also needs `API_URL` set to the API of the build (for example `API_URL=http://localhost:3000/api node server.cjs`), and that API must have `FRONTEND_URL=http://localhost:8080`.

## Deploy the backend

From the repository root, on the branch you deploy from:

1. Make sure everything is committed. Only committed files are deployed.

   ```
   git status
   ```

2. Package the `backend` folder. The zip is created outside the repository and includes neither `node_modules` nor `.env`.

   ```
   git archive --format=zip -o ../parkea-backend.zip HEAD:backend
   ```

3. Upload it. It takes a few minutes: Azure runs `npm install` and restarts the API.

   ```
   az webapp deploy --resource-group parkea-rg --name parkea-api-sena --src-path ../parkea-backend.zip --type zip
   ```

4. Open the health check URL. It must answer `{"status":"ok","service":"PARKEA API"}`. It asks the database too (#378): a 503 with `"status":"error"` means the API is running but the database does not answer (see Troubleshooting).

## Deploy the frontend

If the backend also changed, deploy the backend first.

1. Point the build at the hosted API (only needed once per computer):

   ```
   echo "VITE_API_URL=https://parkea-api-sena-c2bjcbhqg7f3epfz.chilecentral-01.azurewebsites.net/api" > frontend/.env.production.local
   ```

2. Build:

   ```
   cd frontend
   ```

   ```
   npm run build
   ```

3. Package the `dist` folder with the Windows `tar`, which can create zip files:

   ```
   cd dist
   ```

   ```
   /c/Windows/System32/tar.exe -a -c -f ../../../parkea-frontend.zip *
   ```

4. Go back to the root and upload it:

   ```
   cd ../..
   ```

   ```
   az webapp deploy --resource-group parkea-rg --name parkea-web-sena --src-path ../parkea-frontend.zip --type zip
   ```

5. Open the web app URL and reload with Ctrl + F5. The footer must show the release you deployed, for example `v0.5` (#508).

6. Check the security headers: press F12, open the **Network** tab, reload, click the first row (the page) and look at **Response Headers**. `Content-Security-Policy`, `X-Content-Type-Options` and `X-Frame-Options` must be there. The **Console** tab must not show messages that say `Content Security Policy`.

## Database changes (migrations and seeders)

New migrations must run on the hosted database right before deploying the backend that needs them: from the moment a migration changes a table, the old API may fail until the new one is deployed. So package the API first (step 2 of Deploy the backend), then migrate, then upload it (step 3).

Before migrating:

1. Make a copy of the hosted database in MySQL Workbench: **Server > Data Export**, mark `parkea_db`, **Export to Self-Contained File**, **Start Export**. The copy has real personal data: keep it only on your computer, outside the repository, and delete it when the deploy is checked.
2. Read the new migrations and run, read-only (`SELECT`), the checks of their guards. Every count must be 0; if not, fix the data first.

From the root of the repository:

```
cd backend
```

Ask for the database password without showing it or keeping it in the history. Do not edit the text between the quotes: it is only the question. Type the password when it appears (nothing is shown) and press Enter:

```
read -rs -p 'Database password: ' DB_PASS && export DB_PASS && echo
```

Build the address. `encodeURIComponent` keeps symbols such as `@`, `#` or `/` of the password from breaking it. In Git Bash use `node.exe` here, not `node`: inside `$( )`, `node` fails with `stdout is not a tty` and the password stays empty.

```
export DATABASE_URL="mysql://parkeaadmin:$(node.exe -e "process.stdout.write(encodeURIComponent(process.env.DB_PASS))")@parkea-db-sena.mysql.database.azure.com:3306/parkea_db"
```

See which migrations are pending (it changes nothing):

```
npx sequelize-cli db:migrate:status --env production
```

Run them:

```
npx sequelize-cli db:migrate --env production
```

Only on an empty database, load the initial data. The seeder of the primary administrator needs `PRIMARY_ADMIN_EMAIL` and `PRIMARY_ADMIN_PASSWORD` in the same terminal: demo mode (`SEED_DEMO_ADMIN=true`) never seeds this database, because it is not on your computer. Run these commands in Bash (Git Bash on Windows), like the rest of this guide: in zsh, the default terminal of a Mac, `read -p` does something else. `read -s` asks for the password without showing it or keeping it in the history:

```
export PRIMARY_ADMIN_EMAIL='admin@parkeaweb.me'
```

```
read -rs -p 'Administrator password: ' PRIMARY_ADMIN_PASSWORD && export PRIMARY_ADMIN_PASSWORD
```

```
npx sequelize-cli db:seed:all --env production
```

```
unset PRIMARY_ADMIN_EMAIL PRIMARY_ADMIN_PASSWORD
```

Both values follow the rules of the sign-up: a valid email of at most 100 characters, and a password of 8 to 20 characters with an uppercase letter, a number and a special character. Never write the password in the repository or in a chat. After this first seed, as soon as the site is published, change it with step 4 of Administrator email.

Always finish with:

```
unset DATABASE_URL DB_PASS
```

Never run `npm run db:reset` against the hosted database: it deletes the whole database.

The database firewall only accepts the IP addresses listed in **parkea-db-sena > Networking**. If the commands fail with `ETIMEDOUT` or `ECONNREFUSED`, add your current IP there with **Add current client IP address** and save.

The hosted database is separate from everyone's local database. Everything done on the live site stays there.

Migrations applied to the hosted database:

- End of Sprint 2 (November 9, 2026): `20261103080000-add-type-to-payments` and `20261103080100-add-open-ended-to-reservations`, for HU-27 and HU-28. With them it had the 21 migrations of `v0.2`.
- End of Sprint 3 (November 23, 2026): the 12 from `20261111170000-add-email-verified-at-to-users` to `20261123100200-require-api-required-columns` (HU-30, #199, HU-29, #304, #373 and #372). With them it had the 33 migrations of `v0.3`. A copy of the database was made before, and the read-only checks were all 0.
- Sprint 4 (December 6, 2026): the 8 from `20261124100000-create-zone-vehicle-types` to `20261205100000-write-vehicle-brands-as-the-list` (HU-31, #376, #428 and #429). With them it had the 41 migrations of `v0.4`. A copy of the database was made before.
- Sprint 5 (December 20, 2026): the 12 from `20261210200000-add-dates-to-reservations-payments-and-zones` to `20261219100100-add-invitation-actions-to-admin-action-logs` (#391, HU-32, HU-33, HU-36, HU-35, HU-37, #488 and HU-38). With them it has the 53 migrations of `v0.5`. A copy of `parkea_db` was exported before, and a read-only check confirmed that none of the new tables existed (pull request #577).

## Email (Resend)

Since Sprint 2 (card #241) the emails of the live site reach real inboxes through [Resend](https://resend.com). Today they are the password recovery, the email verification (HU-30), the answer to a parking request (HU-33), the invitation to administer a zone (HU-38) and the answer to a PQRS (HU-37). The code still reads the `MAILTRAP_*` names, so on our own computers those settings keep pointing to the Mailtrap sandbox and nothing changes there.

Resend only sends from a domain verified in its account, so PARKEA has its own domain just for email.

| Item | Value |
|---|---|
| Domain | `parkeaweb.me`, registered on Namecheap in Marín's account |
| Domain expiry | **November 6, 2027**. Automatic renewal is off; renewing is paid. |
| Resend account | Marín's, free plan: 100 emails a day and 3,000 a month |
| Resend region | São Paulo (`sa-east-1`) |
| Sender | `PARKEA <no-reply@parkeaweb.me>` |
| Click and open tracking | Off, so the recovery link is never rewritten |
| Receiving | Off. PARKEA only sends emails; `admin@parkeaweb.me` and `contacto@parkeaweb.me` are forwarded by Namecheap (see Administrator email and Personal data requests). |

### DNS records

They are in Namecheap: **Domain List > parkeaweb.me > Manage > Advanced DNS**. In the Host column Namecheap expects only the prefix, never the full domain.

| Type | Host | Value | Purpose |
|---|---|---|---|
| TXT | `resend._domainkey` | The long `p=...` value shown in Resend > Domains > parkeaweb.me | DKIM: proves the emails come from this domain |
| CNAME | `send` | `send.forge.rmta.net.` | SPF and return path |
| CNAME | `rsend` | `rsend-sae1.forge.rmta.net.` | SPF and return path |
| TXT | `_dmarc` | `v=DMARC1; p=none;` | DMARC: helps the emails stay out of spam |

The four `A` records of `@` (185.199.108.153 to 185.199.111.153) and the `CNAME` of `www` point to GitHub Pages. Namecheap added them when the domain was registered; they are not used and do not affect email.

If Resend ever shows the domain as not verified, compare these records with the ones on its domain page.

### API key

Create it in Resend, **API keys > Create API key**, with **Sending access** and only the domain `parkeaweb.me`. Paste it straight into `MAILTRAP_PASS` in Azure and nowhere else: not in the repository, not in a chat, not in a file. Resend shows it only once; if it is lost, delete it in Resend and create a new one.

### Check that it works

1. On the live site, open **¿Olvidaste tu contraseña?** and enter the email of a real account.
2. Within a minute an email from **PARKEA** arrives (check the spam folder too), and its link opens the reset page of the live site.
3. Resend > **Emails** lists every email sent.

The page always answers with the same message, whether the account exists or not and whether the email could be sent or not. If the email does not arrive, read the API log (see Troubleshooting) and look for `Could not send the recovery email`.

### Switch back to Mailtrap

If Resend fails, the daily limit runs out or the domain expires, the site keeps working with Mailtrap without changing any code:

1. In `parkea-api-sena`, set `MAILTRAP_HOST`, `MAILTRAP_PORT`, `MAILTRAP_USER` and `MAILTRAP_PASS` back to the Mailtrap sandbox values. `MAIL_FROM` can stay as it is: Mailtrap accepts any sender.
2. Click Apply twice. The API restarts by itself; no deploy is needed.

From then on the emails go to the Mailtrap inbox instead of real inboxes. To go back to Resend, set the values of the backend table in Environment variables again.

### Administrator email

The primary administrator uses `admin@parkeaweb.me`, so its password recovery emails reach the team and not a domain we do not own (#370).

1. **Team inbox:** a Gmail account only for PARKEA, shared by the team. It is not anyone's personal account, because whoever reads it can reset the administrator password. Its password is never written in the repository or in a chat.
2. **Forwarding:** in Namecheap, in the mail settings of `parkeaweb.me`, forward `admin@parkeaweb.me` to the team inbox. It does not change the Resend records of the table above.
3. **Hosted administrator:** with a MySQL client connected to `parkea-db-sena`, run once:

    ```sql
    UPDATE users SET email = 'admin@parkeaweb.me' WHERE is_primary_admin = 1;
    ```

4. **Check:** on the published site, use "¿Olvidaste tu contraseña?" with `admin@parkeaweb.me` and confirm that the email arrives in the team inbox. On a new database, also set a new password with its link: it replaces the one typed for the first seed.

### Personal data requests

`contacto@parkeaweb.me` is the main channel of the terms and the personal data policy (`/terminos`, #376): there people ask what data PARKEA has, correct it, ask to delete it or revoke the authorization. Since December 2, 2026, Namecheap forwards it to the same team inbox as `admin@parkeaweb.me` (step 2 of Administrator email). The development team answers from that inbox. Since version 2.0 of the terms (#488), a person with a session who already accepted the current terms can also send these requests as a PQRS (#492): they are handled the same way, with the same deadlines counted from the day the PQRS arrived, and the super admin answers them in "PQRS". An account that has not accepted the current version gets 403 `TERMS_NOT_ACCEPTED` on PQRS too, so to revoke the authorization without accepting it, the person writes to the email, as `/terminos` says.

Deadlines, in business days from the day the email arrives (Ley 1581 de 2012, articles 14 and 15):

| Request | Answer within | If it needs more time |
|---|---|---|
| Consulta: what data PARKEA has or how it uses it | 10 business days | Tell the person why before the 10 days end, and answer within 5 more |
| Reclamo: correct, update or delete the data, or revoke the authorization | 15 business days | Tell the person why before the 15 days end, and answer within 8 more |

Before answering:

1. **Check who writes.** A request from the email of the account, or a PQRS (it comes from the session of the account), needs nothing else. From another email, the person attaches a copy of their document, and the legal representative of a minor also a document that shows it, like the registro civil. Without it, ask for it, and do not give or change any data.
2. **Delete the copy of the document once the request is answered**, as `/terminos` promises: delete the email with the attachment and then empty it from the **Trash** of Gmail, which keeps deleted emails for 30 days. Do not download the copy.

Each request, with a MySQL client connected to `parkea-db-sena` and always on the account of the request only:

- **Consulta:** read (`SELECT`) the row of the account in `users` and its rows in `vehicles`, `reservations`, `payments`, `terms_acceptances` (every version of the terms it accepted, #488), `zone_requests` (with `zone_request_photos`), `zone_reviews`, `pqrs` and `zone_admin_invitations` (the ones it received in `invited_user_id` and the ones it sent in `invited_by`, #494), the rows of `admin_action_logs` with its id in `target_user_id`, and, if it administers parking lots, also `zone_admins`, those zones and the photos it uploaded (`zone_photos.updated_by`). The [Data dictionary](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/wiki/Data-dictionary) says what each column is, including the version and the date of the terms it accepted.
- **Correct or update:** the person changes the name and the phone in "Mi perfil". The email and the document cannot be changed there: the team changes them with an `UPDATE` of that account.
- **A minor who turns 18:** the person writes from the email of the account, with the cédula. Run:

    ```sql
    UPDATE users
    SET document_type = 'CC', document_number = 'NUMBER_OF_THE_CEDULA', terms_version = NULL, terms_accepted_at = NULL
    WHERE email = 'EMAIL_OF_THE_ACCOUNT' AND document_type = 'TI';
    ```

    It must answer `1 row(s) affected`. `guardian_consent_at` stays, as proof of the authorization given while the person was a minor, and so does the acceptance as a minor in `terms_acceptances` (#488). The next time the person uses PARKEA, the terms appear with the box for adults only, and nothing else works until they accept them. If another account already has that number, MySQL answers `Duplicate entry` and changes nothing: ask the person.
- **Delete the data or revoke the authorization (#498):** run `backend/scripts/delete-account-data.js` from the folder `backend` of the deployed version, in a terminal with the `DATABASE_URL` of `parkea-db-sena` exported as for the migrations, and `unset DATABASE_URL DB_PASS` afterwards:

    ```bash
    NODE_ENV=production node scripts/delete-account-data.js EMAIL_OF_THE_ACCOUNT
    ```

    It saves nothing: it shows how many rows of each table it would change. If that is right, run it again with `--confirm` at the end. In one transaction it does what `/terminos` promises: the account is deactivated and loses its name (it becomes "Cuenta eliminada"), its email, phone, document and password; its PQRS, reviews, parking requests (with their photos), the invitations it received and its links are deleted; in the invitations it sent, `invited_by` becomes `NULL`; its vehicles are deleted, except the ones of its reservations, which lose the plate, the serial and the description and are removed from its list (`deleted_at`); its reservations and payments stay for the history of the zones and the dashboard, without the last digits of the card; and its rows in `terms_acceptances` stay as proof of the authorization. The change log keeps its lines, which now point to an account that no longer says who it was; the line of a rejected parking request keeps only `Request rejected`, without the name the person gave it. The phone and the photo of a zone it administered stay with the zone, as `/terminos` says; if the person asks, change them in "Editar zona". Do not activate the account again.

    It refuses an administrator or a zone administrator (change the role to "user" first in "Gestión de usuarios") and an account with a reservation that holds a spot or a balance to pay (it must finish it first): it answers `Refused (...)`, ends with code 1 and changes nothing. If it answers "Deadlock", run it again. Running it again with the id it printed says that the data was already deleted; the email no longer exists. Then tell the person that it is done, within the 15 business days.

**When the terms change:** change the text in `frontend/src/components/TermsText.jsx`, give it a new version and date in `frontend/src/constants/terms.js`, put the same version in `backend/src/constants/terms.js`, and deploy the API first and the web app right after it. Every account then sees the new version the next time it uses PARKEA and must accept it. Between the two deploys the web app still shows the old text, and accepting it answers 409 `TERMS_VERSION_OUTDATED`, which asks the person to reload the page. In the other order, the old API would let the accounts of the old version keep using PARKEA, and would answer 409 to every sign-up with the new one. Every version an account accepts stays in `terms_acceptances` (#488), so a new version never loses the date of the old one; an acceptance saved by the old API while its migration ran is copied there when the account accepts the new version.

## Free tier behavior and costs

- The free plan sleeps after about 20 minutes without visits. The first visit after that takes 30 to 60 seconds; then it works normally. Opening the site also wakes the API up. While a request waits 10 seconds or more, the site shows "El servidor se está despertando. Puede tardar hasta un minuto.", and a request with no answer after 60 seconds shows "El servidor no respondió. Intenta de nuevo en unos segundos" (#385).
- While the API is asleep, its two reservation jobs do not run. A pending reservation stops holding its spot when its 15-minute payment deadline passes. Availability checks use that deadline, so the next request can see the spot as available even if the database still shows the reservation as `Pending`.
- When the API wakes up, the jobs resume. On their next run, they mark overdue `Pending` reservations as `Expired` and finish `Active` stays whose end time has passed.
- Each app has a daily CPU quota (60 minutes). Normal use is far below it. Do not run load tests on the live site: if the quota runs out, the app stops until the next day.
- Cost today is 0: the apps use the Free F1 plan, and the MySQL server (B1ms, 20 GiB) is covered by the student offer of 750 hours per month for 12 months. The subscription has no credit card, so it can never charge money; if the 100 USD credit ran out, Azure would stop the services.
- A custom domain is not possible on the Free F1 plan; it requires the Basic B1 plan, which is paid with the credit.

To stop or start an app: web app, **Overview**, **Stop** or **Start**.

## Troubleshooting

| Problem | Cause and fix |
|---|---|
| Login shows "El servidor no respondió. Intenta de nuevo en unos segundos" and the browser console says "blocked by CORS policy" | `FRONTEND_URL` in the backend is missing or different from the web app URL. Fix it and click Apply twice. |
| `az: command not found` | VS Code was open while Azure CLI was installed. Close VS Code completely, or restart the computer. |
| Migrations fail with `ETIMEDOUT` | Your IP is not in the database firewall. See Database changes. |
| Migrations fail with `Access denied ... (using password: NO)` | `DATABASE_URL` has no password: `DB_PASS` was empty, or `node` was used instead of `node.exe` in Git Bash. Run the `read` and the `export` again. |
| Creating a resource fails with "policy violation" | The region is not allowed. Use one of the allowed regions listed above. |
| The recovery email does not arrive | Check the spam folder, then Resend > Emails. If it is not there, read the API log (row below) and look for `Could not send the recovery email`. If Resend is down or the domain expired, switch back to Mailtrap (see Email (Resend)). |
| The website shows "Application Error" or does not open | The startup command is not `pm2 start /home/site/wwwroot/server.cjs --no-daemon`, or the zip has no `server.cjs` (it was built before #302). Check the startup command, build again and deploy. |
| Login shows "El servidor no respondió. Intenta de nuevo en unos segundos" and the browser console has a "Content Security Policy" error about `connect-src` | `API_URL` of the web app is different from the API address of the build. Fix it in Environment variables and click Apply twice. |
| The health check answers 503 `{"status":"error","service":"PARKEA API"}` | The API is running, but the database does not answer. Check `DATABASE_URL`, and that the server `parkea-db-sena` is running in the Azure portal. The API log has `GET /api/health` and `Health check: the database did not answer`, with the error. |
| The API does not start, and its log says `PARKEA cannot start:` | A variable of the API is missing or wrong, and the message names it: `JWT_SECRET` (at least 32 characters, not the example value) or `DATABASE_URL`. Fix it in Environment variables and click Apply twice. |
| The API does not start | Read the live log: `az webapp log tail --resource-group parkea-rg --name parkea-api-sena` (stop with Ctrl + C). |
