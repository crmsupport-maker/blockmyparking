# Admin & Developer Account Setup

How to bootstrap the first privileged account, create the rest, and use the permission
management centre. Replace `<project-id>` with `blockmyparking-3b98a`.

---

## 1. Prerequisites

- Emulators running (`npm run emulators`) for local work, or a deployed Firebase project.
- The app running (`npm run dev` → <http://127.0.0.1:5173>) or the Vercel URL.
- For remote CLI commands: `npx firebase-tools login` and Application Default Credentials
  (`gcloud auth application-default login`) or a service-account key kept outside the repo.

---

## 2. Create the first Developer

Nobody can self-register as Developer. Use one of these:

### Option A - register, then promote (works locally and remotely)

1. Open `/register` and create a resident profile (this always becomes a **Viewer**).
2. Promote the account:

```bash
# local emulators
npm run set-role -- --email you@example.com --role developer --status active --emulators

# remote project (ADC or a service-account key)
npm run set-role -- --email you@example.com --role developer --status active
npm run set-role -- --email you@example.com --role developer --service-account C:\keys\bmp.json
```

3. Sign out and in again (or reload) so the new custom claims are picked up.

### Option B - create the Auth user directly

Firebase Console → Authentication → **Add user** (email + password), then run the same
`set-role` command. The script creates the `users/{uid}` profile if it is missing.

### Emulator demo accounts

`npm run seed` already creates `developer@blockmyparking.test`,
`admin@blockmyparking.test`, `editor@blockmyparking.test` and several residents, all with
password **`BmpDemo#2026`**. The login page shows quick-fill buttons when
`VITE_USE_EMULATORS=true`.

---

## 3. Create Admin and Editor accounts

Once a Developer exists:

- **Developer → Users & roles** (`/developer/users`): create Admin, Editor or Developer
  accounts; promote/demote existing users; disable with a reason; delete accounts.
- **Admin → Team** (`/admin/team`): Admins can create and manage **Editor** accounts only.
- **Resident self-registration** always produces a Viewer.

Rules enforced by the backend (`functions/src/permissions.ts`):

| Actor | May create/assign |
| --- | --- |
| Developer | Editor, Admin, Developer |
| Admin | Editor only |
| Editor | none |

Admins can never modify Admin or Developer accounts. Developer accounts always hold every
permission and cannot be edited in the permission centre.

---

## 4. Permission Management Centre (Developer only)

Open **Developer → Permission management** (`/developer/permissions`).

Tabs:

1. **All Admins / All Editors / All Viewers** - the role matrix. Toggle any page/action,
   search, bulk select, then **Save changes**. A confirmation shows exactly how many grants and
   revocations will be applied. Viewers can only ever hold customer-portal permissions.
2. **Individual Users** - search any account (name, email, uid, role, customer ID, status) and
   cycle each permission: **Inherited → Grant → Deny → Inherited**. Grants and denies are shown
   distinctly. Explicit deny always wins.
3. **Presets** - save a role's current set as a named preset, then apply it to a role or a user.

Effective permission precedence:

```text
Explicit individual deny
  → mandatory restriction (Viewer cannot hold staff permissions)
    → individual grant
      → configured role matrix
        → built-in role default
```

Backend enforcement: every callable resolves the caller's effective permissions from Firestore
(`functions/src/effectivePermissions.ts`) before acting. Changing a permission takes effect on
the user's next request; the UI refreshes its own set when the profile reloads. All changes are
written to `auditLogs` with actor, target, previous/new values and an optional reason.

Bulk revocation is propagated: when a permission is removed from a role, matching individual
grants are stripped from every account in that role.

---

## 5. Configure BHK parking eligibility

**Admin → Parking eligibility** (`/admin/eligibility`):

1. Choose a project.
2. Set the maximum parking spaces per BHK (1-8 BHK, 0-10 spaces).
3. **Save policy**.

The backend stores it as `projects/{id}.parkingPolicy.bhkEntitlements` and enforces:

```text
allocated bays + pending requests + 1 new request ≤ entitlement for the customer's BHK
```

inside the booking transaction. BHK is set per customer in **Admin → Customers → Manage →
Apartment configuration (BHK)**; customers cannot edit it. If a customer has no BHK set, the
entitlement ceiling is not applied (the normal one-active-request rule still is).

Admin access to this page is itself controlled by the Developer permission
`eligibility_rules.update` in the Permission Management Centre.

---

## 6. Invite customers

**Admin → Customer invitations** (`/admin/invitations`):

1. **Generate invitation** - fill name, email, mobile, optional Customer ID, project, block,
   flat, eligible basements, BHK and an optional entitlement override.
2. The system creates a `customerInvitations` record and emails a single-use link
   (`/invite/<token>`). The raw token is shown once in the dialog - copy it if email delivery
   fails.
3. The customer opens the link, sets a password, and is activated as a Viewer with their
   project/block/flat/BHK prefilled.
4. **Resend** issues a new link (the old one dies). **Revoke** disables it. **Details** shows
   email delivery history.
5. Bulk import accepts CSV/XLSX (first sheet): `Full Name, Email, Mobile, Customer ID, Project
   Code, Block Code, Flat, Basement Codes, BHK, Max Entitlement`.

Invitation tokens are stored only as SHA-256 hashes and are redeemed exactly once inside a
transaction.

---

## 7. SMTP for real emails

1. Pick an SMTP provider (Resend, SendGrid, Amazon SES, Postmark, Google Workspace…).
2. Verify your sending domain and obtain host, port, username and password/API key.
3. Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_FROM_EMAIL` as Functions runtime env vars and
   `SMTP_PASS` as a secret:

```bash
npx firebase-tools functions:secrets:set SMTP_PASS
npx firebase-tools deploy --only functions
```

4. With nothing configured, the safe `console` provider logs emails in the emulator/Cloud
   Logging instead - invitations still work locally.

Full details: [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md).

---

## 8. Everyday operations

- **Approvals**: Admin → Booking requests → open a request → approve (allots the bay and
  generates the PDF letter), reject with a reason, or reassign.
- **Maintenance**: Admin → Settings → Maintenance → **Run sweep now** (or the scheduled sweep
  every 5 minutes in production).
- **Settings**: General letter details, notification toggles, booking rules (Admin has a limited
  slice), Editor permissions (Developer only).
- **Audit logs**: Admin/Developer can search and export every sensitive action.

---

## 9. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `permission-denied` after promotion | Sign out/in or reload so claims refresh; verify with `npm run set-role -- --email … --role … --status active --dry-run`. |
| Login says the account is disabled | Re-enable it in Developer → Users & roles (or `set-role --status active`). |
| Admin cannot see a page | Check the role matrix in the Permission Management Centre and the user's overrides. |
| Invitation email not received | Check `emailLogs` in the invitation Details modal, `EMAIL_PROVIDER`, SMTP credentials and spam folders; copy the link shown at generation as a fallback. |
| Invitation link says used/expired | Generate a new one (Resend) - links are single-use. |
| BHK limit not applied | The customer has no BHK configured, or the project policy was not saved; check Admin → Parking eligibility and the customer's BHK. |
