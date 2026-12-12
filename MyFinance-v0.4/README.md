# MyFinance
Live app: https://perfin-seven.vercel.app (built by Vercel from the MyFinance-v0.4 folder, cloud database: Supabase).

A calm, private, mobile-first personal finance app: React + TypeScript + Vite (installable PWA), hosted on Vercel.

**Version 0.3 — login + cloud.** Email/password sign-in (Supabase Auth). Data lives in Supabase PostgreSQL, protected by Row Level Security (each user sees only their own rows). Every change is saved on the phone first (IndexedDB copy + outbox, per user) and uploaded with `apply_changes()` in one database transaction; offline changes upload automatically when back online. No demo mode or sample data exists anywhere.

## Status

| Milestone | Status |
|---|---|
| 1 — Foundation: design system, navigation, dashboard, PWA, database, money engine | ✅ Done |
| 2 — Accounts, income, expenses, full Quick Add + detailed form, history, editing, Recycle Bin | Next |
| 3 — Borrowing & Lending: I Borrowed / I Lent, partial repayments, Settled status, person ledgers, overdue & upcoming | ✅ Done (v0.2) |
| 4 — Voice-to-expense (Gujarati + English) with confirmation screen | |
| 5 — Goals, budgets, analytics, Financial Health Score, Financial Assistant | |
| 6 — PIN/fingerprint lock, offline queue + sync, backup, export (CSV/Excel/PDF), recovery | |
| 7 — Full test pass, Android install test, production deploy | |

## Project layout

```
supabase/migrations/   database tables, security rules, balance views (run in Supabase SQL editor)
src/lib/money.ts       rupee ⇄ paise parsing & Indian formatting (no floating point)
src/lib/finance.ts     calculation engine (balances, loans, budgets, dashboard)
src/data/cloud.ts      load from / upload to Supabase
src/data/sync.ts       change detection & offline queue merging (pure, tested)
src/data/local-db.ts   per-user phone copy + outbox (IndexedDB), cleared on sign-out
src/data/store.tsx     sign-in, loading and saving data
src/lib/loans.ts       borrowing & lending rules (validation, balances, ledgers)
src/i18n.tsx           English / Gujarati interface text
src/pages, components  screens
tests/                 money-engine tests + database tests (real migration in an in-memory Postgres)
```

## Key rules

- Money is stored as whole **paise** (`bigint`). ₹1 = 100 paise.
- Borrowing is not income; lending is not an expense; transfers and opening balances are neither.
- Every table is protected by Row Level Security — each user sees only their own rows.
- Records are soft-deleted (Recycle Bin); hard deletes are blocked; every change is written to `audit_logs`.
- Each transaction id is created on the phone, so retries/offline sync can never create duplicates.

## Commands (for a developer)

```
npm install
npm test          # 52 tests: accounting, borrowing & lending, sync, database security
npm run dev       # local preview
npm run build
```

## Deploying (no coding needed)

1. Unzip the file. Inside you see `package.json`, `src`, `public` … directly (no extra folder).
2. GitHub → your repository → **Add file → Upload files** → drag in **everything inside** the unzipped folder (not the zip, not the folder itself) → **Commit changes**.
3. Vercel picks it up automatically (build settings are inside `vercel.json`). If Vercel → Settings → Build and Deployment → **Root Directory** is set to anything, clear it.
4. Without database settings the app works in **phone mode** (saved on the phone). To switch on cloud + login later: run the two files in `supabase/migrations` in Supabase's SQL Editor, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel → Settings → Environment Variables, and redeploy. Records saved in phone mode move into the new cloud account on first sign-in.
