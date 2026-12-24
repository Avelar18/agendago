# Security status and remediation plan

## Current status: not production-safe

This repository currently uses the Supabase anonymous client directly from the browser. The migration `0001_agendago.sql` creates a policy named `pilot_all` on the application tables for both `anon` and `authenticated`, with unconditional `USING (true)` and `WITH CHECK (true)`.

That policy allows an unauthenticated visitor to read and mutate records outside their own business. The frontend's lojista login does not establish a Supabase Auth identity and therefore cannot be used as a tenant boundary in Row Level Security.

The SHA-256 password hash stored in `lojistas` is not a password-storage scheme. It is fast, unsalted, and exposed to the browser-facing data API under the current policy.

## Required before production

1. Replace the pilot policies with deny-by-default RLS policies and a real identity-to-company ownership model.
2. Migrate lojista accounts to Supabase Auth (or a server-side password verifier using a modern password KDF) and enforce tenant ownership on every read/write.
3. Move privileged Master operations to server-side endpoints. Never authorize Master actions based only on a token kept in browser storage.
4. Move signup, booking, cancellation, payment confirmation, and financial writes into transactional server-side operations or carefully scoped database functions.
5. Enforce appointment overlap prevention in the database, not only in browser availability calculations.
6. Add rate limiting, audit logging, input validation, and tests for cross-tenant access and unauthorized mutations.
7. Review existing records and migrate legacy lojista credentials before removing the pilot policy.

## Changes in this branch so far

- Fixed local-date formatting to avoid UTC date shifts.
- Updated availability calculations to account for service duration and overlapping bookings/blocks.
- Corrected time parsing and reset a selected time when changing to a service whose duration makes that time unavailable.
- Added server-side booking input validation in the browser, cryptographically generated booking confirmation codes, and regression tests for those checks.\n- Added a database trigger migration that serializes writes per company/day and rejects overlapping appointments and blocked intervals, including concurrent inserts.\n- Added a unique index for non-null booking confirmation codes.\n- Added baseline security response headers in Vercel and made the public config endpoint GET-only with no-store caching.\n- Expanded CI to run the full test suite, frontend/API syntax checks, and static assertions for the database integrity migration.

These are functional improvements plus a staged database hardening migration, not a complete deployable security remediation. The current frontend still calls Supabase tables directly and still uses the legacy lojistas password-hash flow. Applying the migration before replacing those calls with server-side endpoints and migrating each lojista to Supabase Auth will break sign-up, public booking, dashboard and Master workflows. The migration has therefore been committed to this branch only and has NOT been applied to any database. Do not keep the pilot policy enabled in a production deployment.

## Deployment warning

The changes in `20261224210000_booking_integrity.sql` are additive and intended to be applied only after reviewing the current database schema and legacy rows. The migration is not applied automatically by this repository's CI. The Supabase project currently has no application tables or migration history, so integration tests against live tables cannot pass until the schema is provisioned.

The Vercel security headers are a baseline, not a substitute for authorization. The public Supabase anon/publishable key is expected to be visible in a browser; the database grants and RLS policies determine what that key can do. Do not place a Supabase secret/service-role key in `.env` variables exposed to the frontend.

**Outstanding blockers:** Supabase Auth migration, tenant-scoped RLS for every table, server-side Master authorization and data operations, secure public booking lookup/cancellation, rate limiting, and end-to-end tests. Until these are completed, the application must remain marked not production-safe.
