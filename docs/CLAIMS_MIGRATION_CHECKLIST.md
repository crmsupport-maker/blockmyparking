# Claims Backfill & Scoped-Parking-Rules Migration Checklist

Viewers need `projectId` and `blockId` in their Firebase Auth custom claims so Firestore can
scope parking reads without per-document lookups. The rules change must be deployed **after**
the claims are in place, or residents will temporarily lose access to their parking board.

> Do not run these steps against production without explicit authorization.
> Never paste secret values into the terminal history or a chat.

## Preconditions

- [ ] A fresh Firestore backup/export exists (`docs/BACKUP_RECOVERY.md`).
- [ ] A Firebase Admin service-account key is stored **outside** the repository.
- [ ] The current rules version is noted (Firebase Console → Firestore → Rules → history).
- [ ] The latest code is on `main` and deployed frontend is known.
- [ ] You have a maintenance window (rules deploy + frontend deploy).

## 1. Inspect without writing (dry run)

```bash
npm run backfill-claims -- --service-account <key.json> --dry-run
```

Expected output:

```text
BMP claim backfill · REMOTE project blockmyparking-3b98a · DRY RUN
Scanned <N> account(s): <X> would change, <Y> unchanged, <Z> skipped (no profile).
```

- [ ] `X` matches the number of accounts whose claims you expect to update.
- [ ] Investigate every `skipped` account (`Z`): it has no Firestore profile and cannot use the app.
- [ ] For Viewers, confirm their profile has a `projectId` and `blockId`. Accounts without one
      cannot book parking anyway, but list them for the owner before proceeding.

## 2. Apply the backfill

```bash
npm run backfill-claims -- --service-account <key.json>
```

The script only rewrites claims that differ and revokes refresh tokens so clients pick up the new
claims on their next refresh. It never modifies Firestore data.

- [ ] Output reports the expected number of updates.
- [ ] Re-run the dry run: it must now report `0 would change`.

## 3. Spot-check

- [ ] Firebase Console → Authentication → a resident → Custom claims show
      `{"role":"viewer","status":"active","projectId":"…","blockId":"…"}`.
- [ ] A staff account has `role/status` (no project scope needed).
- [ ] The app's AuthContext force-refreshes a stale token when the profile scope differs.

## 4. Deploy the scoped rules

Only with authorization:

```bash
# Rules (Firebase is on Blaze for functions; rules deploy works on the deployed project)
npx firebase-tools deploy --only firestore:rules --project blockmyparking-3b98a

# Frontend (Vercel)
vercel --prod --yes
```

## 5. Post-deploy verification

- [ ] A resident signs in and sees the live parking board for their own block.
- [ ] The resident cannot read another project's slots (browser devtools/client test).
- [ ] An Admin/Developer can still see all slots and the inventory pages.
- [ ] A booking can still be held and submitted by a resident.
- [ ] `npm run backfill-claims -- --service-account <key.json> --dry-run` still reports 0 changes.

## 6. Rollback

If residents lose access:

1. Redeploy the previous rules from Firebase Console → Firestore → Rules → version history (or
   `git show <previous-commit>:firestore.rules` → deploy). This restores access immediately.
2. Claims already written are harmless (extra claims are ignored by the old rules).
3. Fix the account's claims with:
   `npm run set-role -- --email <email> --service-account <key.json>` (role stays the same)
   or re-run the backfill.
4. Investigate the resident's profile `projectId`/`blockId` before re-deploying.

## Multi-project note

The current data model stores **one residence per account** (`projectId`, `blockId` on the
profile). Staff accounts are not scoped by the rules. If a person legitimately owns flats in
several projects, they need separate accounts today; supporting multiple residencies requires a
schema change (a `residencies` array and rules using `in`). This is documented as a limitation,
not silently ignored.
