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
- Added a Node regression test suite and a GitHub Actions workflow.

These are functional improvements, not a complete security remediation. Do not apply a restrictive RLS migration until the application has been moved off direct anonymous table access; doing so now would intentionally break the current frontend. Conversely, do not keep the pilot policy enabled in a production deployment.
