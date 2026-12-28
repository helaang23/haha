# Security Specification — IPSeru! Firestore Rules

## Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`private`, `jadwal`, `nilai`, `customChapters`) belongs strictly to `userId` (`ownerId == userId == request.auth.uid`).
2. `ownerId` and `createdAt` are immutable after document creation.
3. All write operations require an authenticated and verified user (`request.auth != null && request.auth.token.email_verified == true`).
4. All timestamp fields (`createdAt`, `updatedAt`) must match `request.time`.
5. No collection allows blanket `list` or cross-user reads; PII (`email`) is strictly isolated in `/users/{userId}/private/info`.
6. Every document ID matches `^[a-zA-Z0-9_\-]+$` with length <= 128.
7. Shadow/ghost fields are rejected using `hasAll`/`hasOnly` on create and `affectedKeys().hasOnly(...)` on update.
8. Arrays and maps are strictly bounded in size and validated by type.

## Dirty Dozen Adversarial Payloads (must return PERMISSION_DENIED)
1. Unauthenticated read of `/users/alice`.
2. Unverified user (`email_verified: false`) writing `/users/alice`.
3. Identity spoofing: user `bob` creating `/users/alice` or setting `ownerId: "alice"`.
4. Shadow/ghost field injection: creating `/users/alice` with extra field `isAdmin: true`.
5. Privilege/type poisoning on update: changing `xp` to `"99999"` (string) or `-50`.
6. Mutating immutable field: changing `ownerId` or `createdAt` on update.
7. Forged timestamp: sending client `Date.now()` instead of `request.time` for `updatedAt`.
8. Oversized ID poisoning: document ID longer than 128 chars or containing spaces/symbols.
9. Oversized string poisoning: `displayName` longer than 80 chars.
10. Cross-user PII read: user `bob` reading `/users/alice/private/info`.
11. Unbounded array poisoning: `tkaHistory` with 50 items (> 20) or `quiz` with 200 items (> 80).
12. Blanket list scraping: user `bob` listing `/users` or `/users/alice/jadwal`.
