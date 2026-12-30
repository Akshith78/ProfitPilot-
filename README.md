# ProfitPilot AI

ProfitPilot AI is a full-stack financial intelligence SaaS workspace for sales, finance, inventory, employees, and AI-assisted business analysis.

## Stack

- React, TypeScript, Tailwind CSS, Recharts
- Node.js, Express, Zod, Prisma sessions
- PostgreSQL and Prisma
- Redis and BullMQ-ready infrastructure
- Docker Compose

## Local setup

1. Install dependencies:
   ```bash
   npm install
   npm install --prefix frontend
   npm install --prefix backend
   ```
2. Start PostgreSQL and Redis:
   ```bash
   docker compose up -d postgres redis
   ```
3. Configure the backend:
   ```bash
   cp backend/.env.example backend/.env
   npm run db:generate --prefix backend
   npm run db:migrate --prefix backend
   ```
   Set `DATABASE_URL`, `JWT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `OAUTH_ALLOWED_EMAILS` to the verified email addresses you approve.
   Register `http://localhost:5173/api/auth/google/callback` as the Google OAuth
   callback, and keep `FRONTEND_URL` / `OAUTH_ALLOWED_ORIGINS` set to the frontend origin.
4. Start both applications:
   ```bash
   npm run dev
   ```
5. Open `http://localhost:5173`.

The API runs at `http://localhost:4000`. Google/Apple sign-in requires a verified provider email that is also listed in the backend-only `OAUTH_ALLOWED_EMAILS` setting. Unlisted addresses are rejected before any account is written. Only an approved address that signs in gets a `User` record; first-time approved users are created with their OAuth identity, and returning users are matched to that identity or existing email. They can then create a private workspace during onboarding; returning users are sent to their existing workspace. Sessions use opaque, hashed database tokens in HttpOnly cookies, and workspace mutations require a same-origin CSRF token.

For local exploration, the login page also offers a shared, fictional, read-only sample workspace using `demo@profitpilot.ai` / `Demo1234!`. The demo login is in-memory (sessions end when the backend restarts), does not use PostgreSQL, and is disabled in production unless `DEMO_LOGIN_ENABLED=true` is explicitly configured. Set `DEMO_LOGIN_EMAIL` and `DEMO_LOGIN_PASSWORD` to override the local demo credentials; do not reuse real account passwords.

The dashboard and business-record APIs derive the active workspace from the authenticated membership; clients never choose a `workspaceId`. Workspace settings and the current sales, expense, product, and employee create/update/delete flows write to the database. The AI assistant remains deterministic browser-side analysis over the loaded workspace records, not an external AI service.

## Database and migrations

The app uses Prisma 7 with PostgreSQL. Local development now has a fresh Compose PostgreSQL database and the `20261229080052_init` migration, generated from the Prisma schema and applied to that empty database. No legacy business records were available to migrate. Do not apply this initial migration to a pre-existing database; inspect and back up that database first, then write a migration that preserves and assigns its existing records to workspaces.

## Database model

Prisma models users, OAuth accounts, database sessions, workspaces, memberships, and tenant-owned business records. Sales, sale items, payments, expenses, products, customers, employees, and stock movements carry workspace ownership; composite relations prevent cross-workspace references.

## Security

- Store `JWT_SECRET`, OAuth credentials, and `OPENAI_API_KEY` in backend environment variables only.
- Use HTTPS and a reverse proxy in deployment.
- Session tokens are random, HttpOnly-cookie values; only their hashes are stored server-side.
- Mutating workspace endpoints check membership and CSRF tokens; business-record queries and writes are scoped server-side.

## Portfolio service payments

The Services page lists fixed-price offers and starts Stripe-hosted Checkout through the backend. Set `STRIPE_SECRET_KEY` in `backend/.env` using a Stripe test key first; never expose it in frontend code. Set `OAUTH_ALLOWED_ORIGINS` (or `FRONTEND_URL`) to the exact website origin. In Stripe Dashboard, enable cards and UPI under payment method settings, and enable the customer portal so AI Add-On subscribers can manage or cancel. Checkout uses Stripe's dynamic payment-method selection, so only methods eligible for the account, currency, customer, and billing flow are shown. UPI requires INR; [Stripe's current Checkout eligibility list](https://docs.stripe.com/payments/upi/accept-a-payment?payment-ui=checkout) lists US, EU, Canada, UK, Australia, Singapore, and Switzerland business locations, not India. International card acceptance also depends on the Stripe account.

The checkout amounts are defined server-side: Starter is ₹1,999 once, Pro is ₹4,999 once, and AI Add-On is ₹999/month. Use Stripe test mode to complete test checkouts before switching to a live key.

## Deploying to Vercel

The repository root is the Vercel project root. `vercel.json` configures separate Vite frontend and Express backend services, routing `/api/*` to Express and other paths to the frontend on the same origin. The API uses the same-origin domain for sessions and OAuth callbacks.

1. Connect the private GitHub repository to Vercel.
2. Create a hosted PostgreSQL database (for example, through Vercel's Neon integration). Do not use the local Docker `DATABASE_URL`.
3. Configure these Vercel environment variables for Production:
   - `DATABASE_URL` — the hosted PostgreSQL connection string.
   - `JWT_SECRET` — a newly generated, strong random secret.
   - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
   - `OAUTH_ALLOWED_EMAILS` — comma-separated approved, verified email addresses.
   - `FRONTEND_URL` and `OAUTH_ALLOWED_ORIGINS` — the exact deployed HTTPS origin.
   - Optional `STRIPE_SECRET_KEY`; demo login remains disabled in production unless intentionally enabled.
4. Register `https://<deployed-domain>/api/auth/google/callback` as the Google OAuth redirect URI.
5. Apply the database migration once against the new, empty hosted database with `npm run db:deploy --prefix backend`. Do not run the initial migration against an existing database; inspect and back up existing data first.

Keep all production values in Vercel's encrypted environment-variable settings. Never commit `.env` files or paste secrets into GitHub.
