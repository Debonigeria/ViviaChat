# VIVID Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **PII Isolation**: Emails, phone numbers, bank account numbers, and private wallet balances live exclusively in `/users/{userId}/private/info`, never in `/users/{userId}` public profiles.
2. **Identity Integrity**: Every user-owned creation (`follows`, `blocks`, `reports`, `live_streams`, `audio_rooms`, `withdrawals`, `wallet_transactions`) must bind `owner/sender/reporter/creator` UID to `request.auth.uid`.
3. **Anti-Privilege-Escalation**: Non-admin users cannot set `isVerified: true`, `isVip: true`, `isSuspended: true`, or write to `/admins/*`, `/platform_settings/*`, `/gifts_catalog/*`, `/coin_packages/*`.
4. **Immutable Ledger & Terminal State Locks**: `wallet_transactions` cannot be updated or deleted by non-admins; `withdrawals` are created only in `pending` state and only admins can transition status to `approved`, `rejected`, or `paid`; ended `live_streams` and `audio_rooms` cannot be reopened by non-admins.
5. **Conversation Privacy & Master Gate**: Only participants listed in `conversations/{convId}.participantIds` (bounded to size 2) can read or write messages in `conversations/{convId}/messages/{msgId}`.
6. **Temporal Integrity & Size Bounds**: Every string field is bounded by `.size()` and timestamps use `request.time`.

## 2. Dirty Dozen Attack Payloads (Must All Return PERMISSION_DENIED)
1. **Self-Verification Shadow Field**: User creates/updates `/users/{uid}` with `isVerified: true`.
2. **Self-Admin Escalation**: Non-admin writes `/admins/{uid}` with `role: "super_admin"`.
3. **Unauthenticated Profile Scrape**: Unauthenticated client lists `/users`.
4. **Cross-User PII Read**: User A reads `/users/{userB}/private/info`.
5. **Fake Wallet Self-Credit**: User A updates `/users/{userA}/private/info` setting `coinBalance: 999999` without valid admin/gateway rules or negative diamond withdrawal.
6. **Self-Approved Withdrawal**: Creator creates `/withdrawals/{id}` with `status: "approved"` or updates their own withdrawal status from `pending` to `paid`.
7. **Conversation Eavesdropping**: User C reads `/conversations/{convAB}/messages/{msgId}` when not in `participantIds`.
8. **Message Impersonation**: User A sends message in `convAB` with `senderId: userB`.
9. **Report Tampering**: Reporter updates `/reports/{id}` to `status: "resolved"`.
10. **ID Poisoning**: Attacker writes document with 1,500-character ID or invalid characters (`../admin`).
11. **Unverified Email Write**: User with `email_verified == false` attempts to create a live stream or report.
12. **Commission Rate Manipulation**: Standard user attempts to update `/platform_settings/config` setting `platformCommissionPct: 0`.
