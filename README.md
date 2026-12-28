# PRIME Estate & Cleaning Services

Public website and staff dashboard for PRIME Estate & Cleaning Services in Lusaka, Zambia.

**Tagline:** Your Property. Our Priority.

## Live website

- Public website: https://akandrew12-oss.github.io/primeestatecleaningwebsite./
- Staff and owner dashboard: https://akandrew12-oss.github.io/primeestatecleaningwebsite./admin/

The public website presents published property listings, property search filters, photo galleries, cleaning and property-care services, and a customer enquiry form. Website enquiries are stored in Supabase and appear in the authorised dashboard. Customers can also contact PRIME directly by WhatsApp, telephone or email.

## Dashboard access

There is no public registration. The Owner invites staff using the dashboard. Each staff member signs in with their own account; access is determined by the assigned role and enforced by database policies.

| Role | Main access |
|---|---|
| Owner | Properties, enquiries, viewings, completed deals and staff access |
| Website Admin | Property listings and photographs; all customer enquiries |
| Property Agent | Published properties, assigned property enquiries and viewing records |
| Cleaning Team | Assigned cleaning enquiries and permitted progress updates |

The Owner alone manages staff accounts and completed-deal records. Website Admin can manage listings and enquiries but cannot manage staff or completed deals. Property Agents cannot create or edit listings. Cleaning Team members see assigned cleaning work only.

## Main capabilities

- Public property listings are loaded from published Supabase records.
- Property photos are managed through the dashboard; supported uploads are JPG, PNG and WebP, up to 8 MB each, with a maximum of 10 photos per property.
- Public enquiry form supports property, land, cleaning and property-management requests.
- Enquiries can be assigned to the relevant property or cleaning team.
- Property viewing records can be recorded and linked to customer enquiries.
- Completed sales and rentals can be recorded by the Owner.
- Owner can invite, deactivate and reactivate staff.
- Owner sign-in requires authenticator-based multi-factor authentication.
- Staff password recovery uses the configured Supabase email service.

## Technical overview

- Frontend: HTML, CSS and browser JavaScript.
- Hosting: GitHub Pages.
- Database, authentication and object storage: Supabase.
- Server-side functions: `invite-prime-staff` and `manage-property-photos`.
- Database setup and access rules: SQL migrations in `supabase/migrations/`.
- Public listing photos are stored in the `prime-property-photos` bucket.
- Browser code contains only the Supabase publishable key. Never place a Supabase service-role key, SMTP password, staff password or other secret in this repository.

## Deployment and maintenance

1. Make website changes on a separate branch and open a pull request.
2. Review the changes before merging into `main`.
3. Confirm the GitHub Pages workflow completes successfully.
4. Test the deployed change on a phone, including the public page and any affected dashboard role.
5. Apply a new SQL migration in the Supabase SQL Editor only when a change requires database updates; do not rerun old migrations without checking their purpose.

Keep the website simple and easy to use. Prefer fixing existing workflows over adding extra dashboard controls.
