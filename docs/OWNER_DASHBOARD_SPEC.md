# PRIME Owner Dashboard — Backend Build Specification

## Purpose
Give authorised PRIME staff a secure way to create, update, publish, archive and manage property listings without editing website code. This document is an implementation specification, not a claim that an admin dashboard or backend is already deployed.

## Owner workflow
1. Sign in through a protected owner route.
2. Create a property record with title, transaction (sale/rent), property type, location, price display, size, description and availability.
3. Upload up to 10 photographs for that property.
4. Preview the public listing before publishing.
5. Edit details, reorder/remove photographs, mark a property available, under offer, sold, rented or archived.
6. Receive and review enquiries with status tracking and an internal note field.

## Recommended architecture
- Keep the existing public website fast and publicly readable.
- Use a managed backend with a relational database for property records and enquiry records.
- Use private authentication with MFA for owner/staff accounts; no public self-registration.
- Store photographs in object storage, not in database rows. Generate safe, resized display variants and retain an original where appropriate.
- Serve published listing photographs through controlled public read access; keep owner documents and internal records private.
- Use server-side authorization for every create, update, delete, upload and status-change operation. Hiding buttons in the browser is not security.
- Keep secrets and privileged service keys on the server only; never commit them to this public repository or expose them in browser JavaScript.

## Data model
### properties
- id (unguessable UUID)
- title
- transaction: sale | rent
- property_type
- location
- price_amount (nullable) and price_label
- size_value and size_unit
- description
- status: draft | published | under_offer | sold | rented | archived
- created_at, updated_at, published_at

### property_photos
- id, property_id, storage_key, alt_text, display_order, created_at
- Enforce a maximum of 10 active photos per property.
- Validate file signature and actual image decoding, not only filename or browser MIME type.
- Allow JPEG, PNG and WebP; reject SVG and executable content.
- Apply upload size limits, rate limits and image processing.

### enquiries
- id, property_id (nullable), customer_name, phone, email (nullable), message
- source, status: new | contacted | viewing | closed
- created_at, updated_at
- Restrict enquiry access to authorised staff; never expose customer records in public listing APIs.

### staff_users and audit_events
- Role-based staff access and an audit trail for sign-ins, listing changes, photo changes and enquiry access/status changes.
- Start with one owner account; add staff only when required.

## Security and privacy acceptance criteria
- MFA for owner accounts and secure session expiry/revocation.
- Server-side role checks on every protected endpoint.
- Login and upload rate limits; generic login errors; secure password reset.
- Validate and normalize all input on the server; encode output on the public site.
- Restrict uploads to image formats, verify file signatures, scan/process images and generate random storage names.
- No private storage bucket exposure, service-role keys in the browser, or secrets in Git.
- Backups for database records and photo storage, with a tested restore procedure.
- Privacy notice updated before collecting enquiries in a database; define retention and deletion handling.
- HTTPS everywhere, security headers, dependency updates and deployment rollback plan.

## Delivery sequence
1. Choose and authorise a backend provider and create its project under the business owner's account.
2. Configure database, storage, authentication, MFA and access policies.
3. Implement and test protected server endpoints and owner dashboard.
4. Connect the public listing grid to published records and photo URLs.
5. Migrate the confirmed Alick Nkhata Road sale listing; do not invent additional listings.
6. Test phone-sized screens, upload limits, access denial, backups and restore.
7. Deploy backend and frontend together, then verify production end-to-end.

## Current confirmed public inventory
Commercial Property Along Alick Nkhata Road — for sale; approximately 2,250 m²; price on enquiry. No rental listing is currently confirmed for publication.

## Current limitation
The present GitHub Pages website is a static site. It has no secure owner login, database, direct photo-upload dashboard or enquiry-management database. Those capabilities must not be simulated with a front-end-only password or browser storage.
