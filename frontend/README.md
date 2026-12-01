# PARKEA — Frontend

React 19 + Vite + Tailwind CSS.

## Setup

1. `cp .env.example .env` and set `VITE_API_URL` (defaults to `http://localhost:3000/api`)
2. `npm install`
3. `npm run dev`

## Structure

- `src/pages/` — route-level views
- `src/components/` — reusable UI components
- `src/context/` — React context (auth state)
- `src/hooks/` — custom hooks
- `src/services/` — API calls (axios)
- `src/routes/` — route definitions and route guards
- `public/server.cjs` — serves the build in Azure with the security headers; Vite copies it into `dist` (see `docs/deployment.md` in `develop`)

## Running tests

Run `npm test` from the `frontend` directory. On a slower computer, use `npm test -- --maxWorkers=2` to run at most two Jest workers at once.
