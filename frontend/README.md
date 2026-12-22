# PARKEA — Frontend

React 19 + Vite + Tailwind CSS v4, with React Router, Axios, Leaflet and Recharts. The rest of the project (backend, database, API and conventions) is in the [main README](../README.md), and the step-by-step guide to run it is [runProjectParkea.md](../runProjectParkea.md).

## Setup

Node.js 22.13 or a later 22, or Node.js 24 or newer (`engines` in `package.json`).

1. `cp .env.example .env`. `VITE_API_URL` is the address of the API, `http://localhost:3000/api` on your computer (`src/config.js` uses that same address when it is not set)
2. `npm ci`
3. `npm run dev`, and open `http://localhost:5173`

After every `git pull` that brings frontend changes, run `npm ci` again, so any new library gets installed.

## Scripts

| Script | Command | Description |
|--------|---------|-------------|
| Development | `npm run dev` | Vite dev server |
| Build | `npm run build` | Production build in `dist` |
| Preview | `npm run preview` | Serves the build to check it |
| Lint | `npm run lint` | ESLint |
| Tests | `npm test` | Jest + React Testing Library, no backend needed |

## Structure

- `src/main.jsx` — React entry point
- `src/App.jsx` — router, AuthProvider, the error screen, the notice of a slow server and the accessibility panel
- `src/index.css` — Tailwind CSS and the PARKEA theme (design tokens in `@theme`)
- `src/config.js` — address of the API (`VITE_API_URL`)
- `src/pages/` — route-level views
- `src/components/` — reusable UI components
- `src/constants/` — version of the terms (`terms.js`), the same as in the backend
- `src/context/` — React context (auth state)
- `src/hooks/` — custom hooks
- `src/routes/` — route definitions and route guards
- `src/services/` — API calls (axios)
- `src/utils/` — helpers: formats, validation rules, error messages, statuses and the rules shared by several screens
- `src/assets/` — images and logos
- `public/server.cjs` — serves the build in Azure with the security headers; Vite copies it into `dist` (see `docs/deployment.md`)
- `public/a11y-init.js` — applies the display options of the accessibility panel before React renders (#431)
- `public/robots.txt` — allows search engines to read the site
- `tests/` — the Jest tests; `tests/setup.js` replaces `src/config.js` with a fixed API address, `tests/mocks/` replaces the CSS and the images, and `tests/helpers/` has data shared by several tests

## Running tests

Run `npm test` from the `frontend` directory. On a slower computer, use `npm test -- --maxWorkers=2` to run at most two Jest workers at once.
