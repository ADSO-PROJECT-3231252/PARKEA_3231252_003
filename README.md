<div align="center">

# 🅿️ PARKEA

### *Smart Urban Parking Reservation System*

**ADSO 3231252 · Group 003 · SENA CDITI**

**[Project wiki](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/wiki)**: requirements, user stories, diagrams, API reference, data dictionary and more

</div>

---

## Table of Contents

- [Project Description](#project-description)
- [Development Team](#development-team)
- [Tech Stack](#tech-stack)
- [Repository Structure](#repository-structure)
- [Project Branches](#project-branches)
- [Installation and Setup](#installation-and-setup)
  - [Prerequisites](#prerequisites)
  - [Backend and Database](#backend-and-database)
  - [Frontend](#frontend-1)
- [Environment Variables](#environment-variables)
- [Available Scripts](#available-scripts)
- [API Endpoints](#api-endpoints)
- [PARKEA Color Palette](#parkea-color-palette)
- [User Stories](#user-stories)
- [Code Conventions](#code-conventions)
- [Project Management and Status](#project-management-and-status)
- [License](#license)

---

## Project Description

**PARKEA** is an intelligent urban parking reservation system that allows users to:

- Create an account and confirm it from their email
- Read the terms and the personal data policy (Ley 1581 de 2012) and accept them before using their account
- Explore available parking zones in their city, with their opening hours
- Reserve a spot in advance to guarantee their space
- Make simulated payments (no real money is charged)
- Manage their registered vehicles
- Rate a zone after their stay and read the reviews of other users
- Send a petition, complaint, claim or suggestion (PQRS) and follow its answer
- Parking lot owners: ask to register their parking lot and, once it is approved, manage it as zone administrators, with its photo, today's reservations and the people they invite to help them
- The super admin: manage zones and their opening hours, users, the parking requests, the reviews and the PQRS, and view real-time metrics

The system is designed under a **MERN-like** architecture (React + Node.js + MySQL) with clear separation between frontend, backend, and persistence layer.

**Published site:** [https://parkea-web-sena-gcf8d5ggfcdncyam.chilecentral-01.azurewebsites.net](https://parkea-web-sena-gcf8d5ggfcdncyam.chilecentral-01.azurewebsites.net), hosted on Azure (see [docs/deployment.md](docs/deployment.md)). It runs on a free plan: after 20 minutes without visits the first page takes 30 to 60 seconds to load.

### Documented Scope (SRS)

> The system operates under a **mandatory reservation model**: a vehicle must have an active reservation to occupy a spot. Drive-in parking without a prior reservation is not supported. This is a documented limitation, not an omission.

---

## Development Team

| Name | Scrum role | GitHub | Branches |
|------|------------|--------|----------|
| **Michael Isaza** | Product Owner · Developer | [@MichaelIsaza](https://github.com/MichaelIsaza) | `isaza_backend`, `isaza_frontend` |
| **Jhoan Marín** | Scrum Master (Sprint 1) · Developer | [@jhoanmarin227](https://github.com/jhoanmarin227) | `marin_backend`, `marin_frontend` |
| **Stiven Sánchez** | Scrum Master (Sprint 4) · Developer | [@Stiven5-ctrl](https://github.com/Stiven5-ctrl) | `stiven_backend`, `stiven_frontend` |
| **David León** | Scrum Master (Sprint 2) · Developer | [@David-Leon1089](https://github.com/David-Leon1089) | `leon_backend`, `leon_frontend` |
| **Jhoan Almario** | Scrum Master (Sprint 3) · Developer | [@centinel117](https://github.com/centinel117) | `almario_backend`, `almario_frontend` |
| **Julián Quintero** | Scrum Master (Sprint 5) · Developer | [@JulianQuintero-02](https://github.com/JulianQuintero-02) | `julian_backend`, `julian_frontend` |

> The Product Owner is the same for the whole project. The Scrum Master rotates every sprint.

---

## Tech Stack

Versions are the ranges declared in each `package.json`.

### Frontend
| Technology | Version | Purpose |
|------------|---------|---------|
| React + React DOM | ^19.2.7 | UI library |
| Vite | ^8.1.1 | Bundler and dev server |
| Tailwind CSS (+ `@tailwindcss/vite`) | ^4.3.3 | Utility-first CSS, theme tokens via `@theme` |
| React Router DOM | ^7.18.1 | SPA routing |
| Axios | ^1.18.1 | HTTP client for the REST API |
| lucide-react | ^1.33.0 | Icons |
| Recharts | ^3.10.1 | Charts in the admin dashboard |
| Leaflet | ^1.9.4 | Interactive map (OpenStreetMap tiles) |
| React Leaflet | ^5.0.0 | React components for the zones map |
| Jest + React Testing Library | ^30.5.2 / ^16.3.3 | Frontend tests (dev dependencies) |

### Backend
| Technology | Version | Purpose |
|------------|---------|---------|
| Node.js | 24.15.0 | JavaScript runtime (version used by the team). Both `package.json` accept 22.13 or a later 22, or 24 and newer (#380) |
| Express | ^5.2.1 | Web framework |
| Sequelize | ^6.37.8 | MySQL ORM |
| sequelize-cli | ^6.6.5 | Migrations and seeders (dev dependency) |
| mysql2 | ^3.23.1 | Database driver |
| jsonwebtoken | ^9.0.3 | Stateless authentication (JWT) |
| bcrypt | ^6.0.0 | Password hashing |
| express-validator | ^7.3.2 | Request validation |
| Helmet | ^8.3.0 | HTTP security headers |
| CORS | ^2.8.6 | Cross-origin policy |
| dotenv | ^17.4.2 | Loads the `.env` file |
| express-rate-limit | ^8.7.1 | Attempt limits on sign-in, sign-up, password recovery, the verification email, the password change, the parking requests, the photos, the reviews, the PQRS and the invitations |
| Nodemailer | ^10.1.7 | The emails: verification, password recovery, the answer to a parking request, the invitation to administer a zone and the answer to a PQRS (Mailtrap on your computer, Resend on the published site) |
| UUID | ^14.0.1 | Unique identifiers |
| nodemon | ^3.1.14 | Auto-reload in development (dev dependency) |
| Jest + Supertest | ^30.5.2 / ^7.3.1 | Backend tests (dev dependencies) |

### Database
| Technology | Version | Purpose |
|------------|---------|---------|
| MySQL | 8.0 or later (8.4 on Azure) | Relational database engine |

### Development Tools
| Tool | Use |
|------|-----|
| Git + GitHub | Version control, pull requests and the GitHub Projects board |
| Postman | Manual API testing |
| Azure (App Service + Azure Database for MySQL) | Hosting of the published site |
| Resend | Sending the emails of the published site |
| VS Code | Primary IDE |
| ESLint | JavaScript linter (frontend and backend, ^10.6.0) |

---

## Repository Structure

```text
PARKEA_3231252_003/
│
├── 📁 backend/
│   ├── src/
│   │   ├── app.js            # Express config (middlewares, routes, error handler)
│   │   ├── server.js         # Entry point (checks the variables and the DB connection, starts the jobs, listens)
│   │   ├── 📁 assets/        # Logo that travels inside the emails
│   │   ├── 📁 config/        # Sequelize config (reads DATABASE_URL) and the check of the variables at startup (checkEnv.js)
│   │   ├── 📁 constants/     # Error codes (errorCodes.js), vehicle types and brands, PQRS types and statuses, version of the terms
│   │   ├── 📁 controllers/   # Business logic (one per module)
│   │   ├── 📁 jobs/          # Background jobs (reservation expiration and finalization)
│   │   ├── 📁 middlewares/   # Auth, attempt limits (rateLimit.js) and express-validator rules (*.validator.js)
│   │   ├── 📁 migrations/    # 53 Sequelize migrations: they create the database
│   │   ├── 📁 models/        # Sequelize models (22 tables)
│   │   ├── 📁 routes/        # API route definitions
│   │   ├── 📁 seeders/       # Demo data: roles, zones, the primary administrator and the demo zone administrator
│   │   ├── 📁 services/      # Rules shared by controllers: free spots for some hours (availability.js), vehicle types and creation of a zone, administrators of each zone, the zone admin panel, photos, reviews, open items of an account and deletion of its data (#498)
│   │   └── 📁 utils/         # Helpers (mailer and email layout, link and session tokens, simulated payment, stay pricing, zone hours, validation, rules of plates, brands, names, phones and NIT, offensive words, the checks of a photo, history of the terms, log of server errors)
│   ├── 📁 tests/             # Jest + Supertest tests (npm test)
│   │   └── 📁 integration/   # Tests against a MySQL database (npm run test:integration)
│   ├── 📁 scripts/           # CP-060 load test (prepare-cp060.js, load-cp060.js) and the deletion of the data of an account (delete-account-data.js, #498)
│   ├── .env.example
│   ├── .sequelizerc          # Paths used by sequelize-cli
│   ├── API_REFERENCE.md      # Every endpoint with its rules and error codes
│   ├── eslint.config.js
│   ├── jest.integration.config.js  # Jest config of the integration tests
│   └── package.json
│
├── 📁 frontend/
│   ├── public/
│   ├── src/
│   │   ├── main.jsx          # React entry point
│   │   ├── App.jsx           # Router + AuthProvider
│   │   ├── index.css         # Tailwind CSS + PARKEA theme (design tokens via @theme)
│   │   ├── 📁 assets/        # Images, logos, illustrations
│   │   ├── 📁 components/    # Shared UI (Header, Footer, Layout, AuthCard, dialogs, FieldRow, MetricCard, ZoneMap, LocationPicker, the zone form, the photos, the stars and reviews, "Mi parqueadero", the accessibility panel, and the terms: TermsText, TermsConsent, TermsGate, TermsCheck)
│   │   ├── 📁 constants/     # Version of the terms (terms.js), the same as the backend
│   │   ├── 📁 context/       # Global state (AuthContext)
│   │   ├── 📁 hooks/         # Custom React hooks (useAuth, useZoneForm, useZoneReviews, usePqrsList and others)
│   │   ├── 📁 pages/         # Route-based views
│   │   ├── 📁 routes/        # Route definitions and the guards (ProtectedRoute, GuestRoute, NotForAdminRoute)
│   │   ├── 📁 services/      # API calls (Axios)
│   │   ├── 📁 utils/         # Helpers: format, validators, error messages, statuses, open and extended stays, zone hours, photos, reviews, PQRS, invitations, the session
│   │   └── config.js         # Address of the API (VITE_API_URL)
│   ├── 📁 tests/             # Jest + React Testing Library tests (npm test)
│   ├── .env.example
│   ├── babel.config.cjs      # Only used by Jest
│   ├── eslint.config.js
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
│
├── 📁 database/
│   ├── schema.sql            # Readable reference of the database design (22 tables)
│   └── README.md
│
├── 📁 docs/
│   ├── deployment.md         # How the site is published on Azure, and the emails with Resend
│   └── README.md             # Index (technical manual and accessibility report to be added)
│
├── .editorconfig             # Shared editor settings (UTF-8, LF, final newline)
├── .mailmap                  # One name per author in the Git history
├── runProjectParkea.md       # Short step-by-step guide to run the project
└── README.md                 # ← This document
```

---

## Project Branches

| Branch | Purpose |
|--------|---------|
| `main` | Stable releases: `develop` is merged into it with a pull request, and the tag of the version goes here (#380) |
| `develop` | Integration of backend and frontend; README and `database/schema.sql` go here directly |
| `backend` | Integrated backend work |
| `frontend` | Integrated frontend work |
| `integration/sprint-N` | The integration of each sprint: `backend` and `frontend` merged on a branch created from `develop`. It is deployed to Azure and then merged into `develop` |
| `{name}_backend` / `{name}_frontend` | Each member's personal work (see the team table) |
| Short-lived branches (e.g. `docs-terms`) | Changes that go straight to `develop`. They are deleted once their pull request is merged, like every task branch; the personal branches and `integration/*` stay (#380) |

**Workflow:** Simplified Git Flow. Each member works on their personal branch and opens a PR to their area branch (`backend` or `frontend`), which needs one approval from another member. The area branches are integrated into `develop` at the end of each sprint; before that, the version of the release goes in both `package.json` and their `package-lock.json`, and the footer of the site shows it, for example `v0.5` (#508, see `docs/deployment.md`); a fix released later, such as `v0.5.1`, changes it the same way in both folders. Files not tied to one area (README, `database/schema.sql`) go to `develop` through their own PR. At each release, `develop` is merged into `main` through a pull request and the tag of the version goes on `main`; the tags `v0.1`, `v0.2` and `v0.3` are on `develop`, from before this rule (#380). A fix made directly in `develop` or in an integration branch goes back to its area branch through a pull request in the same sprint, so the next integration does not undo it (#380).

### Pull request checks

Open the pull request and select the **Checks** tab. The **CI** workflow has three jobs:

- **Frontend** installs dependencies, runs ESLint and Jest, and builds the frontend.
- **Backend** installs dependencies, runs ESLint and runs the Jest unit tests.
- **Backend integration (MySQL)** (#381) installs dependencies and runs the integration tests (`npm run test:integration`) against a MySQL 8 database of its own, built from zero with the migrations and the seeders.

A green check means all steps in that job passed. Pull requests to `develop` run the three jobs. Pull requests to `frontend` run only **Frontend**, and pull requests to `backend` run **Backend** and **Backend integration (MySQL)**; the jobs that do not run appear as `skipped`. If a job shows a red X, open it and expand the failed step to read the error. For a Jest failure, look for `FAIL` in the **Run tests** (or **Run the integration tests**) log to find the test file and the failing assertion.

To check the five-minute target, open the workflow run summary and read the duration of each job. **Frontend** and **Backend** are stopped after 10 minutes and **Backend integration (MySQL)** after 15, and a stopped job shows a red X.

---

## Installation and Setup

The short version, step by step: [runProjectParkea.md](runProjectParkea.md).

### Prerequisites

- [Node.js](https://nodejs.org) 22.13 or a later 22, or 24 and newer: the versions of `engines` in both `package.json` (#380). The team uses 24.15.0
- [MySQL](https://mysql.com) ≥ 8.0 (the service must be running)
- [Git](https://git-scm.com)

### Backend and Database

The database is created with the **Sequelize migrations and seeders**. `database/schema.sql` is only a readable reference of the same design: do not run it on the database you use with the migrations.

```bash
# 1. Clone the repository
git clone https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003.git
cd PARKEA_3231252_003/backend

# 2. Install dependencies
npm install

# 3. Create your .env from the example and fill it in (see Environment Variables)
cp .env.example .env
```

4. Create the empty database in MySQL:

```sql
CREATE DATABASE parkea_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

5. Create the tables and load the demo data (run inside `backend/`):

```bash
npx sequelize-cli db:migrate
npx sequelize-cli db:seed:all
```

> The 53 migrations create the 22 tables: roles, users, vehicles, zones, zone_schedules, zone_vehicle_types, parking_spots, reservations, payments, password_reset_tokens, email_verification_tokens, admin_action_logs, zone_admins, zone_requests, zone_request_vehicle_types, zone_request_schedules, zone_photos, zone_request_photos, zone_reviews, pqrs, terms_acceptances and zone_admin_invitations.
> The seeders add the `admin`, `user` and `zone_admin` roles, 4 demo zones open 24 hours with their vehicle types and their parking spots, and the primary administrator, already verified, which accepts the terms the first time it signs in (#376). It gets the email and password of `PRIMARY_ADMIN_EMAIL` and `PRIMARY_ADMIN_PASSWORD`. With both empty and `SEED_DEMO_ADMIN=true` (the value of `.env.example`), it is the demo administrator `admin@parkea.com`, whose password the repository does not keep: demo mode is for the PARKEA team, who knows it, and anyone else sets the two values. Demo mode also adds the demo zone administrator `zona@parkea.com`, of the zone Centro, with the same password (HU-32). With neither, the seeders stop and create no administrator (see Environment Variables).
> A new account accepts the terms with the checkbox of the sign-up, and must confirm its email before signing in. On your computer the email arrives in your Mailtrap inbox, so fill in the `MAILTRAP_*` variables (see Environment Variables).

6. Start the development server:

```bash
npm run dev

# Server running at: http://localhost:3000
# Health check:      http://localhost:3000/api/health → {"status":"ok","service":"PARKEA API"}
#                    (503 {"status":"error","service":"PARKEA API"} while MySQL does not answer)
```

> If the server stops with `ECONNREFUSED`, the MySQL service is not running. If it stops with `PARKEA cannot start:`, fix the variable it names in `backend/.env` (#378).

### Frontend

```bash
# 1. Navigate to frontend
cd ../frontend

# 2. Install dependencies
npm install

# 3. Configure environment variables
cp .env.example .env

# 4. Start development server
npm run dev

# App running at: http://localhost:5173
```

> After every `git pull` that brings frontend changes, run `npm ci` so any new library gets installed.

---

## Environment Variables

Never commit a `.env` file: only `.env.example` goes to the repository.

### Backend (`backend/.env`)

```env
# Server
PORT=3000
NODE_ENV=development

# Database (the only database setting the API reads)
DATABASE_URL=mysql://USER:PASSWORD@localhost:3306/parkea_db

# Only for the integration tests (npm run test:integration): a database
# whose name ends in _test, because the tests delete it and build it again
TEST_DATABASE_URL=mysql://USER:PASSWORD@localhost:3306/parkea_test

# JWT
# JWT_SECRET needs at least 32 characters, and this example value does not
# work: it is public, so the API does not start with it (#378). Create one with
#   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
# and paste it in place of the example.
JWT_SECRET=change_this_to_a_long_random_secret
JWT_EXPIRES_IN=1h

# CORS: address of the frontend
FRONTEND_URL=http://localhost:5173

# Emails (verification, password recovery, parking requests, invitations and
# PQRS answers): Mailtrap on your computer
MAIL_FROM=
MAILTRAP_HOST=sandbox.smtp.mailtrap.io
MAILTRAP_PORT=2525
MAILTRAP_USER=your_mailtrap_user
MAILTRAP_PASS=your_mailtrap_password

# Primary administrator for a new database.
# Set both values to create the administrator with your own credentials.
# Write the password between the single quotes: without them, dotenv cuts it
# at a #. It cannot have a single quote itself.
PRIMARY_ADMIN_EMAIL=
PRIMARY_ADMIN_PASSWORD=''

# Local development only, for the PARKEA team, who knows the password of the
# demo administrator admin@parkea.com. With both values empty, seed it.
# Anyone else sets the two values above. Disable demo mode in production.
SEED_DEMO_ADMIN=true
```

| Variable | Used for |
|----------|----------|
| `PORT` | Port of the API (default 3000) |
| `NODE_ENV` | Sequelize environment (default `development`) |
| `DATABASE_URL` | MySQL connection, used by the server and by sequelize-cli. Without it the API does not start (#378) |
| `TEST_DATABASE_URL` | MySQL database of the integration tests only. Its name must end in `_test`: the tests delete it and build it again with the migrations and the seeders. Not needed to run the project or `npm test` |
| `JWT_SECRET` / `JWT_EXPIRES_IN` | Signing and lifetime of the session token (default 1h). `JWT_SECRET` needs at least 32 characters and cannot be the example value of `.env.example`, which is public: without a valid one the API does not start (#378) |
| `FRONTEND_URL` | Origin allowed by CORS, and address of the links in the emails (default `http://localhost:5173`) |
| `MAILTRAP_*` | SMTP account for the emails: verification, password recovery, the answer to a parking request, the invitation to administer a zone and the answer to a PQRS. On your computer, the Mailtrap sandbox: without it a new account cannot be confirmed. The published site uses Resend with the same names (see [docs/deployment.md](docs/deployment.md)) |
| `MAIL_FROM` | Sender of the emails. Leave it empty on your computer; the published site uses `no-reply@parkeaweb.me` |
| `PRIMARY_ADMIN_EMAIL` / `PRIMARY_ADMIN_PASSWORD` | Email and password of the primary administrator that the seeders create on a new database. Set both or neither. The password needs 8 to 20 characters, an uppercase letter, a number and a special character. Write it between single quotes, as in `.env.example`: without them, dotenv cuts it at a `#`, and it cannot have a single quote itself |
| `SEED_DEMO_ADMIN` | With `true` and both values above empty, the seeders create the demo administrator `admin@parkea.com`, only on a database of your computer (`localhost`, `127.0.0.1` or `::1`). With `true` they also create the demo zone administrator `zona@parkea.com`, of the zone Centro, with the same password (HU-32). It is for the PARKEA team, who knows its password: anyone else sets the two values above |

> If the MySQL password has special characters, encode them in `DATABASE_URL` (for example `$` → `%24`, `@` → `%40`).

> If your `backend/.env` is older than #370, add `SEED_DEMO_ADMIN=true` (or the two `PRIMARY_ADMIN_*` values): without them `npm run db:seed` and `npm run db:reset` stop at the seeder of the administrator.

### Frontend (`frontend/.env`)

```env
VITE_API_URL=http://localhost:3000/api
```

---

## Available Scripts

### Backend
| Script | Command | Description |
|--------|---------|-------------|
| Development | `npm run dev` | nodemon + auto-reload |
| Production | `npm start` | Plain Node |
| Lint | `npm run lint` | ESLint |
| Tests | `npm test` | Jest + Supertest, no MySQL needed |
| Integration tests | `npm run test:integration` | Jest + Supertest against MySQL, on the database of `TEST_DATABASE_URL` (it is deleted and built again) |

### Database (run inside `backend/`)
| Task | Command |
|------|---------|
| Create the database | `npm run db:create` |
| Create or update the tables | `npm run db:migrate` |
| Load the demo data (only once) | `npm run db:seed` |
| Start over: delete the database and build it again (local only) | `npm run db:reset` |
| Undo the last migration | `npx sequelize-cli db:migrate:undo` |
| Remove the demo data | `npx sequelize-cli db:seed:undo:all` |

### Frontend
| Script | Command | Description |
|--------|---------|-------------|
| Development | `npm run dev` | Vite dev server |
| Build | `npm run build` | Production build |
| Preview | `npm run preview` | Build preview |
| Lint | `npm run lint` | ESLint |
| Tests | `npm test` | Jest + React Testing Library, no backend needed |

### CP-060 local load test

Run from `backend/` in Git Bash with Node.js and local MySQL. Create a dedicated database named `parkea_cp060`. In both terminals, use a `DATABASE_URL` that points to that local database. Keep credentials in your local environment.

In the first terminal, install dependencies, migrate and seed the new database, then start the API:

```bash
npm ci
npm run db:migrate
SEED_DEMO_ADMIN=true npm run db:seed
npm start
```

In the second terminal, prepare the 50 test accounts and their vehicles, then run the load test. Run these commands in the same shell so both scripts use the same temporary password:

```bash
export CP060_PASSWORD="$(node -p "require('node:crypto').randomBytes(24).toString('hex')")"
node --env-file=.env scripts/prepare-cp060.js
node --env-file=.env scripts/load-cp060.js
```

The script starts user journeys for 30 seconds and lets ongoing journeys finish. It reports the request count, errors, p95, maximum response time and requests taking 3 seconds or more for each route. Run it only against the local API. See the [recorded CP-060 results](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/wiki/Testing#cp-060-local-load-test).

---

## API Endpoints

Base URL: `http://localhost:3000/api`. **Public**: no token. **Authenticated**: any signed-in account, with either kind of session. **User**: the role `user` or `zone_admin` with a user session; an administrator gets 403 `FORBIDDEN_ROLE` (#316). **Admin**: the administrator role (the super admin) with an administrator session. **Zone admin**: the role `zone_admin` with an administrator session, only for the zones it manages; a zone of someone else answers 404 `ZONE_NOT_FOUND` (HU-32). Each token has a kind of session (#481): `POST /auth/login` opens a user session (roles `user` and `zone_admin`; with the right password, the super admin gets 403 `USE_ADMIN_LOGIN`), and `POST /auth/login-admin` an administrator session (roles `admin` and `zone_admin`; with the right password, a `user` gets 403 `NOT_ADMIN_ACCOUNT`). A wrong password answers only 401 `INVALID_CREDENTIALS` in both, so nobody learns which accounts are administrators. A route checks the role first (403 `FORBIDDEN_ROLE`) and then the session: the session of the other login answers 403 `WRONG_SESSION`, and the session stays valid. Protected routes expect the header `Authorization: Bearer <token>`; a token stops working when the password of its account changes. An account that has not accepted the current version of the terms gets 403 `TERMS_NOT_ACCEPTED` on every protected route except `GET /users/me` and `POST /users/me/terms` (#376).

| Module | Method and route | Access | Story |
|--------|------------------|--------|-------|
| Health | `GET /health` | Public | — |
| Auth | `POST /auth/register` (with the acceptance of the terms; the account is created as not verified) | Public | HU-01, HU-30 |
| Auth | `POST /auth/login` (user session) | Public | HU-05, HU-30, #481 |
| Auth | `POST /auth/login-admin` (administrator session) | Public | HU-06, HU-30, #481 |
| Auth | `POST /auth/verify-email`, `POST /auth/resend-verification` | Public | HU-30 |
| Auth | `POST /auth/forgot-password`, `POST /auth/reset-password` | Public | HU-07 |
| Profile | `GET /users/me`, `PUT /users/me`, `PUT /users/me/password` | Authenticated | HU-08 |
| Profile | `POST /users/me/terms` (accept the current version of the terms) | Authenticated | #376 |
| Vehicles | `POST /vehicles`, `GET /vehicles`, `GET /vehicles/:id` | User | HU-10, HU-11 |
| Vehicles | `GET /vehicles/brands?type=` (the brands of a vehicle type, for the brand field) | Authenticated | HU-10, #429 |
| Vehicles | `PUT /vehicles/:id`, `PATCH /vehicles/:id/default` | User | HU-11, HU-12 |
| Vehicles | `DELETE /vehicles/:id` (soft delete) | User | HU-13 |
| Zones | `GET /zones`, `GET /zones/:id` (with the opening hours) | Public | HU-09, HU-29 |
| Zones | `GET /zones/:id/availability` (the free spots of a vehicle type for some hours, before reserving) | Public | HU-14, HU-29, HU-31 |
| Zones | `GET /zones/all` (a zone admin gets only its zones) | Admin, zone admin | HU-19, HU-32 |
| Zones | `POST /zones` (with the opening hours and an optional `contactPhone`) | Admin | HU-20, HU-29, HU-33 |
| Zones | `PUT /zones/:id` (with the opening hours and an optional `contactPhone`; a zone admin does not send the name, the address or the location) | Admin, zone admin | HU-21, HU-29, HU-32, HU-33 |
| Zones | `PATCH /zones/:id/toggle` | Admin, zone admin | HU-19, HU-32 |
| Zones | `GET /zones/:id/photo`, `GET /zones/:id/photo/thumbnail` (the photo and its small version, as files; `?v=` is the `photoVersion` of the zone) | Public | HU-35 |
| Zones | `PUT /zones/:id/photo` (the photo and its small version in base64) | Zone admin | HU-35 |
| Zones | `DELETE /zones/:id/photo` | Admin, zone admin | HU-35 |
| Reviews | `GET /zones/:id/reviews` (the visible reviews of a zone and their replies, newest first) | Public | HU-36 |
| Reservations | `POST /reservations` (inside the opening hours; with `openEnded: true` for a stay without an exit time) | User | HU-14, HU-27, HU-29 |
| Reservations | `GET /reservations` (paginated), `GET /reservations/:id` | User | HU-15, HU-18 |
| Reservations | `PATCH /reservations/:id/cancel` | User | HU-16 |
| Reservations | `PATCH /reservations/:id/finish` (finish an open stay) | User | HU-27 |
| Reservations | `PATCH /reservations/:id/extend` (extend a stay or switch it to an open stay, up to the closing time) | User | HU-28, HU-29 |
| Reviews | `POST /reservations/:reservationId/review` (one review of a finished reservation) | User | HU-36 |
| Payments | `POST /payments/:reservationId` | User | HU-17 |
| Payments | `POST /payments/:reservationId/balance` (balance of an open stay) | User | HU-27 |
| Dashboard | `GET /admin/dashboard` and `/admin/dashboard/{occupancy, payments-status, recent-payments, reservations-by-zone, alerts}` | Admin | HU-22 |
| Users | `GET /admin/users`, `GET /admin/users/logs` | Admin | HU-23 |
| Users | `PATCH /admin/users/:id/role`, `PATCH /admin/users/:id/status` | Admin | HU-23 |
| Parking requests | `POST /zone-requests` (one Pending per account, with an optional photo), `GET /zone-requests/mine` | User | HU-33, HU-35 |
| Parking requests | `GET /zone-requests/:id/photo`, `GET /zone-requests/:id/photo/thumbnail` (the photo of one of my requests while it is Pending) | User | HU-35 |
| Parking requests | `GET /admin/zone-requests?status=`, `POST /admin/zone-requests/:id/approve` (creates the zone and makes the account its zone admin), `POST /admin/zone-requests/:id/reject` (with a reason) | Admin | HU-33 |
| Parking requests | `GET /admin/zone-requests/:id/photo`, `GET /admin/zone-requests/:id/photo/thumbnail` (the photo of a Pending request) | Admin | HU-35 |
| Mi parqueadero | `GET /my-parking/zones/:id/summary` (spots taken now, reservations and income of today), `GET /my-parking/zones/:id/reservations` ("Reservas de hoy") | Zone admin | HU-34 |
| Reviews | `POST /my-parking/reviews/:reviewId/reply` (one reply to a review of my zone) | Zone admin | HU-36 |
| Reviews | `PATCH /admin/reviews/:reviewId/hide` | Admin | HU-36 |
| PQRS | `POST /pqrs`, `GET /pqrs/mine` | User | HU-37 |
| PQRS | `GET /admin/pqrs?status=`, `PATCH /admin/pqrs/:id/review` (status `InReview`), `PATCH /admin/pqrs/:id/answer` | Admin | HU-37 |
| Invitations | `GET /my-parking/zones/:id/admins`, `POST /my-parking/zones/:id/invitations` (invite a registered account to administer my zone) | Zone admin | HU-38 |
| Invitations | `GET /zone-invitations`, `POST /zone-invitations/:id/accept`, `POST /zone-invitations/:id/reject` (the invitations of my account) | User | HU-38 |
| Invitations | `GET /admin/zones/:id/admins`, `POST /admin/zones/:id/invitations`, `DELETE /admin/zones/:zoneId/admins/:userId` (remove a zone admin from one zone) | Admin | HU-38 |
| Invitations | `GET /admin/zone-invitations`, `POST /admin/zone-invitations/:id/approve`, `POST /admin/zone-invitations/:id/reject` (the invitations of a zone admin wait for the super admin) | Admin | HU-38 |

Business errors come back as `{ "code": "...", "message": "..." }`. Validation errors come back as `{ "code": "VALIDATION_ERROR", "errors": [...] }`, without `message`: each item of `errors` names the field (`path`) and its message (`msg`), and an item about one day of the opening hours also has its `day`. The errors of a reservation outside the opening hours (`OUTSIDE_ZONE_HOURS`, `ZONE_CLOSED_THAT_DAY`) also bring `hours`, the hours of that day. A route that does not exist returns 404 `ROUTE_NOT_FOUND`. Sign-in, sign-up, password recovery, the verification email, the password change, the parking requests, the uploads of a photo, the reviews, the PQRS and the invitations have attempt limits and answer 429 `TOO_MANY_REQUESTS` when one is reached. The codes are listed in `backend/src/constants/errorCodes.js`, and the frontend shows them in Spanish with `translateError(code)`. Every endpoint, with its rules, its errors and the attempt limits, is described in [backend/API_REFERENCE.md](backend/API_REFERENCE.md).

---

## PARKEA Color Palette

Colors are defined in `frontend/src/index.css` as Tailwind v4 custom CSS variables.

### Primary Green
| Token | Hex | Use |
|-------|-----|-----|
| `parkea-50` | `#ECF7F1` | Soft backgrounds |
| `parkea-100` | `#D0EADD` | Subtle borders |
| `parkea-200` | `#A5D6BF` | Soft hover |
| `parkea-300` | `#6FBD9B` | Focus rings |
| `parkea-400` | `#3F9E75` | Medium emphasis |
| `parkea-500` | `#2A8560` | Secondary buttons |
| `parkea-600` | `#1F6B4D` | **Primary buttons, links** |
| `parkea-700` | `#17503A` | Active hover |
| `parkea-800` | `#103728` | Dark text |
| `parkea-900` | `#0A2318` | Headings |

### Semantic
| Token | Hex | Use |
|-------|-----|-----|
| `warning` | `#8A5A0E` | Warnings |
| `warning-soft` | `#FDF3E2` | Warning background |
| `danger` | `#B3261E` | **Errors** |
| `danger-soft` | `#FBEBEA` | Error background |
| `info` | `#1B5FA8` | Information |
| `info-soft` | `#EAF1FA` | Info background |

### Neutrals
| Token | Hex | Use |
|-------|-----|-----|
| `neutral-50` | `#F6F8F7` | **Page background** |
| `neutral-100` | `#EDEFEE` | Secondary cards |
| `neutral-200` | `#DCE0DE` | **Input borders** |
| `neutral-300` | `#BFC5C2` | Dividers |
| `neutral-400` | `#949B98` | Placeholders |
| `neutral-500` | `#6E7572` | Decorative icons/placeholders only — fails text contrast |
| `neutral-600` | `#545B58` | Secondary text, labels |
| `neutral-700` | `#3D4441` | Primary text |
| `neutral-800` | `#272C2A` | Headings |
| `neutral-900` | `#161A18` | Maximum contrast text |

### Other Colors
| Token | Hex | Use |
|-------|-----|-----|
| `gold-500` | `#F5C518` | Default vehicle star and the stars of the zone reviews (HU-36) |
| `flag-yellow` | `#FCD116` | Colombian plate stripe |
| `flag-blue` | `#003893` | Colombian plate stripe |
| `flag-red` | `#CE1126` | Colombian plate stripe |
| `illustration` | `#F1F8F1` | Background of the 404 page, the light green at the edges of its picture |

> A color that is not in this palette is added as a new token in `@theme`, never as a loose value.

### Typography
| Token | Family | Use |
|-------|--------|-----|
| `font-display` | Barlow Condensed | Headings |
| `font-sans` | Barlow | Body text |
| `font-mono` | IBM Plex Mono | Code, IDs, plates, amounts |

| Text size | Size | Use |
|-----------|------|-----|
| `text-display` | 34px / 600 | Page titles |
| `text-title` | 24px / 600 | Section titles |
| `text-subtitle` | 18px / 600 | Subtitles |
| `text-body` | 15px / 400 | Body text |
| `text-label` | 13.5px / 500 | Labels and buttons |
| `text-caption` | 12.5px / 400 | Helper text |

Radii: `rounded-sm` 6px, `rounded-md` 10px, `rounded-lg` 12px. Spacing uses multiples of 4.

---

## User Stories

Each user story is an issue with its acceptance criteria, traceability and Definition of Done. Its current status and its pull requests are on the issue and on the **PARKEA - Sprint Board** (Projects tab of the repository).

| ID | Story | Responsible | Issue |
|----|-------|-------------|-------|
| HU-01 | User Registration | @jhoanmarin227 | [#136](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/136) |
| HU-02 | View the PARKEA Homepage (Public) | @MichaelIsaza | [#137](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/137) |
| HU-03 | Homepage — Authenticated User | @MichaelIsaza | [#138](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/138) |
| HU-04 | Homepage — Administrator | @MichaelIsaza | [#139](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/139) |
| HU-05 | User Login | @jhoanmarin227 | [#140](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/140) |
| HU-06 | Administrator Login | @jhoanmarin227 | [#141](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/141) |
| HU-07 | Password Recovery | @jhoanmarin227 | [#142](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/142) |
| HU-08 | User Profile Management | @jhoanmarin227 | [#143](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/143) |
| HU-09 | Browse Available Zones | @jhoanmarin227 | [#144](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/144) |
| HU-10 | Register Vehicle | @MichaelIsaza | [#145](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/145) |
| HU-11 | View My Registered Vehicles | @MichaelIsaza | [#146](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/146) |
| HU-12 | Edit Vehicle Information | @centinel117 | [#147](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/147) |
| HU-13 | Delete a Vehicle | @centinel117 | [#148](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/148) |
| HU-14 | Reserve a Spot | @MichaelIsaza | [#149](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/149) |
| HU-15 | View Reservation Confirmation | @MichaelIsaza | [#150](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/150) |
| HU-16 | Cancel a Reservation | @jhoanmarin227 | [#151](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/151) |
| HU-17 | Simulated Payment | @centinel117 | [#152](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/152) |
| HU-18 | View Booking History | @Stiven5-ctrl | [#153](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/153) |
| HU-19 | Parking Zone Management | @Stiven5-ctrl | [#154](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/154) |
| HU-20 | Create Parking Zone | @Stiven5-ctrl | [#155](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/155) |
| HU-21 | Edit Parking Zone | @Stiven5-ctrl | [#156](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/156) |
| HU-22 | Administrative Dashboard | @David-Leon1089 | [#157](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/157) |
| HU-23 | User Management | @David-Leon1089 | [#158](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/158) |
| HU-24 | Sign Out | @MichaelIsaza | [#159](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/159) |
| HU-25 | View Zones on Map | @jhoanmarin227 | [#160](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/160) |
| HU-26 | Reservation Expiration | @MichaelIsaza | [#161](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/161) |
| HU-27 | Open-Ended Stay | @jhoanmarin227 | [#225](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/225) |
| HU-28 | Extend Stay | @jhoanmarin227 | [#226](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/226) |
| HU-29 | Parking Zone Opening Hours | @MichaelIsaza | [#242](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/242) |
| HU-30 | Email Verification | @jhoanmarin227 | [#265](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/265) |
| HU-31 | Vehicle Types per Parking Zone | @MichaelIsaza | [#416](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/416) |
| HU-32 | Zone Administrator | @jhoanmarin227 | [#473](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/473) |
| HU-33 | Parking Registration Requests | @jhoanmarin227 | [#474](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/474) |
| HU-34 | Zone Administrator Panel | @MichaelIsaza | [#475](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/475) |
| HU-35 | Photo of a Zone | @MichaelIsaza | [#476](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/476) |
| HU-36 | Zone Reviews | @Stiven5-ctrl | [#477](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/477) |
| HU-37 | PQRS (Petitions, Complaints, Claims and Suggestions) | @JulianQuintero-02 | [#478](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/478) |
| HU-38 | Zone Administrator Invitations | @JulianQuintero-02 | [#479](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/issues/479) |

### Signed-in home and sign-out

- **HU-03 — Authenticated home:** After signing in, a user can open the home page to see a personal welcome, reservation information and available parking zones. The navigation also gives access to "Mis reservas" and "Mis vehículos".
- **HU-24 — Sign out:** Open the account menu in the header and select "Cerrar sesión". The home page shows the visitor view again. If another tab has a protected page open, such as "Mis vehículos", that tab returns to the sign-in screen.

### Terms and personal data (#376)

`/terminos`, linked from the footer and the sign-up, has the terms and the personal data policy (Ley 1581 de 2012). The sign-up asks to accept them, and with `TI` also the authorization of the legal representative. An account that has not accepted the current version, user or administrator, sees them with "Aceptar" and "Cerrar sesión" before anything else. The current version is 2.0 (#488, #565), and every version an account accepts is kept with its date in `terms_acceptances` (#488). Requests about the data go to `contacto@parkeaweb.me`, and the data of an account is deleted on request with `backend/scripts/delete-account-data.js` (#498, see [docs/deployment.md](docs/deployment.md)).

---

## Code Conventions

### Backend
- **Naming language (official team decision):** domain/business names — files, models, and controller functions that represent a business entity or action (e.g. `Usuario`, `Zona`, `vehiculo.controller.js`, `cambiarRol`) — stay in **Spanish**, since they reflect the data model vocabulary already defined in the SRS. Everything else (internal variable names, code comments, log/error messages) is in **English**.
- **Errors:** business errors are `{ code, message }` and validation errors are `{ code: VALIDATION_ERROR, errors }`; the codes are English uppercase with underscores in `constants/errorCodes.js`
- **Models:** PascalCase singular (e.g., `Usuario`, `Vehiculo`)
- **Tables:** Plural snake_case in DB (e.g., `users`, `parking_spots`)
- **Database changes:** always through a new migration in `src/migrations`
- **Deleted records:** soft delete (`deleted_at`), never removed from the database
- **Controllers:** async/await with try/catch. An unexpected error goes to `next(error)`: the handler of `app.js` answers 500 `INTERNAL_ERROR` and logs the method and the path of the request, never its query string or body (#378)
- **Validation:** express-validator rules in separate `*.validator.js` files inside `middlewares/`

### Frontend
- **Language:** Spanish for UI text, English for code and code comments
- **Routes (official team decision):** English (e.g. `/login`, `/forgot-password`, `/admin/login`)
- **Error messages:** always `translateError(code)` from `utils/errorMessages.js`; never compare or show the backend `message`
- **Icons:** lucide-react with Tailwind classes (`className="h-4 w-4"`), never the `size`/`color` props; decorative icons get `aria-hidden="true"`
- **Colors:** only the theme tokens; secondary text uses `neutral-600` (`neutral-500` fails contrast)
- **Shared code:** reuse `utils/` (format, validators) and `components/` (ConfirmDialog, FieldRow) instead of copying them
- **Accessibility:** WCAG 2.1 AA — keyboard access, visible focus, and status messages announced to screen readers
- **Components:** PascalCase (e.g., `Login.jsx`)
- **Hooks:** camelCase with `use` prefix (e.g., `useAuth`)
- **Services:** camelCase (e.g., `authService.js`)
- **Styles:** Tailwind CSS utilities, PARKEA theme in `index.css`

### Git
- **Branches:** one per member and area: `{name}_backend`, `{name}_frontend`
- **Commits:** in English, small (one step or file each), with a prefix: `feat:`, `fix:`, `refactor:` or `docs:`
- **Pull requests:** title and description in English, to the area branch (`backend`/`frontend`), approved by another member before merging
- **Linking:** each PR is linked to its issue from the **Development** panel and says `Part of #<issue>` (`Closes` does not work because PRs do not target `main`)

---

## Project Management and Status

### Scrum on GitHub Projects

The work is managed with Scrum on the **PARKEA - Sprint Board** (Projects tab of the repository):

- **Columns:** Backlog → To Do → In Progress → In Review (PR) → Done
- **Item types:** User Story, Technical Task and Audit Finding, with Sprint, Priority (Must / Should / Could) and Points
- **Definition of Done:** meets the acceptance criteria · PR reviewed and approved by another member · validates input and handles errors · no credentials in the repository · README updated

### Sprints and Key Dates

| Period | Dates | Notes |
|--------|-------|-------|
| Sprint 1 | Oct 13 – Oct 26, 2026 | Sprint review on Oct 27, version `v0.1` |
| Sprint 2 | Oct 27 – Nov 9, 2026 | Audit 2 on Nov 10, version `v0.2` |
| Sprint 3 | Nov 10 – Nov 23, 2026 | Version `v0.3`, deployed on Nov 23 |
| Sprint 4 | Nov 24 – Dec 7, 2026 | Version `v0.4`, deployed on Dec 6 |
| Feature freeze | Nov 24, 2026 | From this date only fixes. Some new features still entered in Sprint 4, because the instructor allowed it |
| Sprint 5 | Dec 8 – Dec 21, 2026 | Version `v0.5`, deployed on Dec 20. Feature freeze from Dec 18 |
| Sprint 6 | 2027, to be confirmed | |
| Final demo | 2027, to be confirmed | Demo and individual presentation. It was planned for Dec 1, 2026 |

**Sprint 1 goal:** finish the reservation confirmation, the simulated payment, zone management and creation, user management and the zones map, and close the pending fixes of the stories already delivered.

**Sprint 2 goal:** let users cancel a reservation, see their booking history, park without a chosen exit time and extend a stay (HU-16, HU-18, HU-27 and HU-28), and make the system more reliable with stronger validations and error handling, attempt limits, safe handling of simultaneous requests, real recovery emails and the first frontend tests.

**Sprint 5 goal:** a third role, the zone administrator, for the owners of a parking lot: they ask to register it, and once the super admin approves it they manage only their own zones; and the reviews of the zones and the PQRS (HU-32 to HU-38).

### Technical Work Status

| Task | Priority | Status |
|------|----------|--------|
| Integrate `backend` and `frontend` into `develop` | High | Done at the end of every sprint: `v0.1` (Sprint 1), `v0.2` (Sprint 2), `v0.3` (Sprint 3), `v0.4` (Sprint 4) and `v0.5` (Sprint 5). Since `v0.4`, `develop` goes to `main` with each release |
| Automated testing (unit + integration) | High | In progress: Jest + Supertest in the backend since Sprint 1 and Jest + React Testing Library in the frontend since Sprint 2; since #373 the backend also has integration tests against MySQL (`npm run test:integration`). At `v0.5`: 1918 backend unit tests, 622 backend integration tests and 2922 frontend tests, 5462 in 303 files, all passing (see the [Testing](https://github.com/ADSO-PROJECT-3231252/PARKEA_3231252_003/wiki/Testing) page of the wiki) |
| Server/cloud deployment | Low | Done: published on Azure (App Service + Azure Database for MySQL), see [docs/deployment.md](docs/deployment.md). It runs `integration/sprint-5` (`v0.5`), deployed on December 20, 2026 |
| Performance measurement | Medium | Done: the SRS load test CP-060 (under 3 seconds with 50 concurrent users) passed on December 2, 2026, against the local API (#384). See [CP-060 local load test](#cp-060-local-load-test). Not against the published site: its free plan has 60 CPU minutes a day |
| API documentation (Swagger/OpenAPI) | Medium | Today the reference is the endpoint table above and [backend/API_REFERENCE.md](backend/API_REFERENCE.md) |

---

## License

PARKEA is an academic project of SENA. This repository has no license, so its code may not be copied, modified or shared without permission. GitHub's terms still allow viewing and forking it on GitHub.

© 2026 — ADSO 3231252 · Group 003

---

<div align="center">

**[⬆ Back to top](#table-of-contents)**

</div>
