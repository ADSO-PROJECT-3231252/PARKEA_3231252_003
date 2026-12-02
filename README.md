# PARKEA_3231252_003
Smart Urban Parking Reservation System  ·  ADSO 3231252  ·  003  ·  SENA CDITI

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
