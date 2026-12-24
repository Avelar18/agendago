# AgendaGo security status

## Current status: improved, not yet production-ready

The previous pilot migration granted unconditional read/write access to anonymous and authenticated clients. The frontend also used a custom username plus unsalted SHA-256 password hash in the browser. Those patterns are being replaced.

## Implemented in the v2.0.0 release candidate

- Lojista signup/login/password changes now use Supabase Auth with e-mail and password.
- Company creation is performed by a server endpoint that validates the caller's Supabase JWT and invokes one atomic database function. The tenant owner ID comes from the verified Auth user, never from a browser-supplied owner ID.
- The database hardening migration removes the permissive pilot policy, scopes tenant operations to `auth.uid()`, and keeps billing, signup intake, financial data and platform configuration server-only.
- Public booking pages receive only the company/service/availability fields they need. Customer booking lookup and cancellation now go through a server endpoint that verifies both booking code and WhatsApp; the browser no longer reads customer phone numbers from the bookings table.
- Master operations remain server-side and use the service-role key only in server functions.
- Plan changes/payment requests are validated against the authenticated owner and recorded atomically by a server-only RPC. Tenant owners cannot update subscription status, paid-through date, or billing amount directly.
- Booking overlap protection remains in the separate database integrity migration.

## Existing pilot/test accounts

The old username/password records in `lojistas` are not credentials that Supabase Auth can accept. v2 does not import legacy password hashes or silently create Auth users. Before production onboarding, recreate any needed test users through Supabase Auth with their test e-mail addresses and associate each company with the matching `auth.users.id`. Do not delete old test data as part of this release; take a backup and perform any data mapping as a separate reviewed migration. The current inspected Supabase project had no public tables/migrations, so no legacy table migration was performed.

## Required Vercel environment variables

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-only; never prefix with a public/client variable name)
- `MASTER_PASSWORD`
- `MASTER_USER` (optional)
- Existing Pix/support variables as needed.

## Deployment order

1. Review the branch and configure the private Vercel environment variables.
2. Apply the schema baseline `0001_agendago.sql`, then `20261224190000_security_hardening.sql`, then `20261224210000_booking_integrity.sql` to the empty Supabase project.
3. Deploy the matching frontend and API together. Do not apply the hardening migration to a different app version.
4. Verify signup, e-mail confirmation, login, tenant isolation, public booking, lookup/cancellation, payment notice, Master approval and renewal.
5. Configure Auth e-mail templates/redirect URLs and a production SMTP provider before onboarding customers.

## Remaining production blockers

- Distributed rate limiting and abuse protection for signup, public booking, support and booking lookup/cancellation must be configured before public onboarding.
- End-to-end tests against a staging Supabase project, including cross-tenant negative tests.
- Review Master payment/renewal operations for atomicity and add audit logging.
- Configure and test production e-mail delivery and the allowed redirect URL for password recovery.
- Review privacy/retention, backups, monitoring and incident response.

The Supabase project was inspected and had no public tables or registered migrations at the time of this work. No user accounts or business records were deleted, and no database migration has been applied by this branch update. The legacy `/api/data` route is disabled in the release candidate so the former custom-auth path cannot bypass Supabase Auth. This branch is not a production deployment.
