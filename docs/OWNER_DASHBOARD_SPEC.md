# PRIME Website and Dashboard — Current Implementation

## Purpose

This document describes the website and staff dashboard currently implemented in this repository. It replaces the earlier proposed-build specification, which no longer reflected the deployed system.

## Public website

The public website is hosted on GitHub Pages and reads published property listings and photographs from Supabase.

Visitors can:
- Browse published properties and filter by transaction, location and property type.
- Open a property details view and browse its photographs.
- Contact PRIME through WhatsApp, telephone or email.
- Submit an enquiry for a property, land, cleaning or property-management service.
- Request cleaning support for residential, office, deep-clean, move-in/move-out and post-construction work.

Website enquiries are stored in Supabase. The public listing interface must not expose customer enquiry records or internal staff information.

## Staff dashboard

The dashboard is available at `/admin/`. There is no public staff registration; the Owner invites staff.

### Roles and access

| Role | Intended and implemented access |
|---|---|
| Owner | Full business access: property listings and photos, all enquiries, viewings, completed deals and staff access |
| Website Admin | Manage property listings and photos; view and manage customer enquiries; no staff management or completed-deal access |
| Property Agent | View published properties; manage assigned property enquiries; record and manage own property viewings; cannot create or edit listings |
| Cleaning Team | View assigned cleaning enquiries and make permitted progress updates; no property, staff or financial administration |

Role restrictions are enforced by Supabase database policies and server-side functions, not only by hiding dashboard controls. Inactive staff members cannot access assigned enquiries.

### Dashboard workflows

- **Properties:** create and edit listings, manage publication status and manage property photographs.
- **Photographs:** JPG, PNG and WebP; maximum 8 MB per image and 10 photographs per property. The photo-management function validates uploads and enforces role permissions.
- **Enquiries:** review customer requests, update status and assign work to the appropriate team.
- **Viewings:** record a property viewing, client details, interest, outcome and follow-up; optionally link it to an enquiry.
- **Completed deals:** Owner-only records for completed sales and rentals. An enquiry, offer or negotiation is not a completed deal.
- **Staff access:** Owner-only invitations, staff directory and activation/deactivation controls.

Cleaning Team users see assigned cleaning work only. Property Agents see assigned property enquiries only. Website Admin and Owner can review the wider enquiry inbox.

## Backend and deployment

- **Frontend:** HTML, CSS and browser JavaScript.
- **Hosting:** GitHub Pages.
- **Database and authentication:** Supabase.
- **Object storage:** Supabase Storage bucket `prime-property-photos`.
- **Edge Functions:** `invite-prime-staff` and `manage-property-photos`.
- **Database policies and schema:** SQL migrations in `supabase/migrations/` (currently numbered through migration 013).
- **Owner security:** authenticator-based multi-factor authentication is required by the dashboard flow.
- **Password recovery:** Supabase Auth email recovery, using the configured redirect to the dashboard.

Only the Supabase publishable key belongs in browser code. Service-role keys, SMTP credentials, passwords and recovery tokens must remain private and must never be committed to the repository.

## Privacy and customer information

The website includes a privacy notice and website terms. Enquiry records are available only to authorised staff according to their role and assignment. Staff should use customer information only to respond to and manage the enquiry.

Any request to correct or delete customer information should be handled by the business through its authorised operational process. Do not publish customer contact details or enquiry messages in public listings, source code or documentation.

## Release and verification checklist

For every website or dashboard change:

1. Make the change on a separate Git branch and open a pull request.
2. Review the change and merge only after the code is ready.
3. Confirm the GitHub Actions deployment completes successfully.
4. Open the live website on a phone and test the changed workflow.
5. Where permissions change, test with the affected staff role as well as the Owner.
6. Where database structure or policies change, add a new migration and apply it in the Supabase SQL Editor. Do not rerun an existing migration without reviewing its effects.

## Remaining operational checks

The following should be treated as release-readiness work until they have been explicitly tested and documented:

- Confirm a usable backup and restore procedure for database records and stored property photographs.
- Verify recovery and staff deactivation behavior end to end.
- Review Supabase Auth and public enquiry abuse protections, including rate limits.
- Complete a phone-based end-to-end test of public enquiries, assignment, staff access, property-photo upload and viewing records.
- Confirm that privacy requests and customer-record retention are handled consistently.

## Product direction

Keep PRIME easy to understand. The public website should help customers find properties and request services. The dashboard should show each staff member only the work and actions needed for their role. Prefer improving reliability and clarity over adding more features.
