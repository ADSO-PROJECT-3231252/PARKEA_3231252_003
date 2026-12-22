# Run PARKEA locally

The steps to run PARKEA on your computer, in order. For the rest of the project information (tech stack, API, conventions), see the [README](README.md).

## 1. Requirements

- Node.js 22.13 or a later 22, or Node.js 24 or newer (not 23): check it with `node -v`. The team uses 24.15.0.
- MySQL 8, with the service running.
- Git. Run the commands below in Git Bash.

## 2. Get the code

```bash
git clone https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003.git
cd PARKEA_3231252_003
git checkout develop
```

`main` has the last release (`v0.5`, with its tag), and `develop` has the latest integrated work, which goes to `main` with each release. Work from `develop`.

## 3. Run the backend

Create your `.env` from the example:

```bash
cd backend
cp .env.example .env
```

Open `backend/.env` and fill in:

- `DATABASE_URL`: your local MySQL user and password, for example `mysql://root:your_password@localhost:3306/parkea_db`. If the password has special characters, encode them (`$` → `%24`, `@` → `%40`). The user must be allowed to create databases.
- `JWT_SECRET`: at least 32 characters, and not the example value of `.env.example`, which is public. Create one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` and paste it.
- `MAILTRAP_HOST`, `MAILTRAP_PORT`, `MAILTRAP_USER`, `MAILTRAP_PASS`: the SMTP settings of your Mailtrap sandbox inbox. They send every email of PARKEA: the one that confirms a new account, the password recovery, the answer to a parking request, the invitation to administer a zone and the answer to a PQRS. Without them you can still sign in as the administrator, but a new account cannot be confirmed.
- `PRIMARY_ADMIN_EMAIL` and `PRIMARY_ADMIN_PASSWORD`: the email and password you want for the administrator. Write the password between the single quotes of `.env.example`, for example `PRIMARY_ADMIN_PASSWORD='...'`: without them, dotenv cuts it at a `#`, and it cannot have a single quote itself. It needs 8 to 20 characters, an uppercase letter, a number and a special character. Only the PARKEA team, who knows the password of the demo administrator `admin@parkea.com`, can leave both empty and keep `SEED_DEMO_ADMIN=true`: that password is not written in the repository, so anyone else fills in these two values.

Install the dependencies, create the database and load the demo data:

```bash
npm ci
npm run db:create
npm run db:migrate
npm run db:seed
```

Run `npm run db:seed` only once: the second time it fails with `Validation error` because the demo data is already there. To start over, see step 6.

If it stops with `Set PRIMARY_ADMIN_EMAIL and PRIMARY_ADMIN_PASSWORD`, fill in those two values (or, in the PARKEA team, `SEED_DEMO_ADMIN=true`) and run only the seeder of the administrator, because the rest of the demo data is already there:

```bash
npx sequelize-cli db:seed --seed 20260808234824-demo-primary-admin.js
```

Start the API:

```bash
npm run dev
```

It is ready when it prints `PARKEA server running on http://localhost:3000`. Open http://localhost:3000/api/health: it must answer `{"status":"ok","service":"PARKEA API"}`. While MySQL does not answer, it answers 503 with `"status":"error"`.

If it stops with `ECONNREFUSED`, the MySQL service is not running. If it stops with `PARKEA cannot start:`, fix the variable it names in `backend/.env`.

## 4. Run the frontend

In a second terminal, from the repository root:

```bash
cd frontend
cp .env.example .env
npm ci
npm run dev
```

Open http://localhost:5173.

## 5. Sign in

- Administrator: the email and password of `PRIMARY_ADMIN_EMAIL` and `PRIMARY_ADMIN_PASSWORD` (or `admin@parkea.com` in demo mode), at http://localhost:5173/admin/login. It is already verified, so it needs no email.
- Zone administrator (HU-32, only in demo mode): `zona@parkea.com`, with the password of the demo administrator. It manages the zone Centro at http://localhost:5173/admin/login, and reserves as a user at http://localhost:5173/login.
- User: create an account with “Crear cuenta” at http://localhost:5173/register. Then open the email “Confirma tu correo de PARKEA” in your Mailtrap inbox and click “Confirmar mi correo”: from then on the account can sign in. The link works for 24 hours. If it expired, try to sign in: the page tells you to confirm the email and offers “Reenviar correo”.
- Every account must accept the terms and the personal data policy (#376): a new account checks the box of the sign-up, and the administrator sees them with “Aceptar” the first time it signs in.

## 6. Start over with a clean database

```bash
cd backend
npm run db:reset
```

> **Warning:** `db:reset` deletes the whole database with all its data, and then builds it again with the migrations and the demo data. Use it only on your local database: check that `DATABASE_URL` in `backend/.env` points to `localhost`, never to the Azure database.

## 7. After a `git pull`

- Run `npm ci` in `backend` and in `frontend`, so any new library gets installed.
- Run `npm run db:migrate` in `backend`, so any new migration is applied.

## Run the tests

The backend tests use Jest and Supertest. They don't need MySQL running.

```bash
cd backend
npm test
```

Every test is listed with ✓ when it passes. They are in `backend/tests/`.

The backend integration tests (`npm run test:integration`, in `backend/tests/integration/`) do need MySQL: they run on the database of `TEST_DATABASE_URL`, whose name must end in `_test`, because they delete it and build it again (see Environment Variables in the [README](README.md)).

The frontend tests use Jest and React Testing Library. They don't need the backend running.

```bash
cd frontend
npm test
```

They are in `frontend/tests/`. The screen tests (like `Login.test.js`) replace the calls to the API with fake answers.
