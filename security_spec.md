# Security Specification & Invariants

## 1. Data Invariants
1. Agency brands, calendars, and posts belong strictly to the authenticated, email-verified agency user (`userId == request.auth.uid`).
2. A calendar cannot exist without an existing parent brand owned by the same `userId`.
3. A post cannot exist without an existing parent calendar owned by the same `userId`.
4. `review_links` cannot be listed (`allow list: if false`) so unguessable `magicToken` values cannot be enumerated.
5. Client magic-link reviewers on `/review_links/{magicToken}/posts/{postId}` cannot modify copy (`hook`, `caption`, `cta`, `hashtags`, `visualBrief`), `version`, or `userId`; they can only transition `status` between `Pending Review -> Approved` (only when `commentResolved == true`) or `Pending Review/Approved -> Needs Revision` (with non-empty `clientComment` and `commentResolved == false`), while asserting `incoming().version == existing().version`.

## 2. Adversarial Payloads (The Dirty Dozen)
1. Unauthenticated read/list of `/brands`, `/calendars`, `/posts`, or `/review_links` -> `PERMISSION_DENIED`.
2. Authenticated user reading or listing another user's `/brands`, `/calendars`, or `/posts` -> `PERMISSION_DENIED`.
3. Unverified email user creating a `/brands` document -> `PERMISSION_DENIED`.
4. Brand creation with spoofed `userId` not matching `request.auth.uid` -> `PERMISSION_DENIED`.
5. Brand creation with extra shadow field (`isAdmin: true`) -> `PERMISSION_DENIED`.
6. Calendar creation referencing a non-existent or unowned `brandId` -> `PERMISSION_DENIED`.
7. Post creation referencing a non-existent or unowned `calendarId` -> `PERMISSION_DENIED`.
8. Oversized ID poisoning (`150`-char document ID or invalid characters) -> `PERMISSION_DENIED`.
9. Magic-link reviewer trying to list `/review_links` -> `PERMISSION_DENIED`.
10. Magic-link reviewer attempting to overwrite `caption`, `hook`, or `hashtags` -> `PERMISSION_DENIED`.
11. Magic-link reviewer attempting to set `status: "Approved"` while `commentResolved == false` -> `PERMISSION_DENIED`.
12. Magic-link reviewer attempting to approve with a stale `version` (`incoming().version != existing().version`) -> `PERMISSION_DENIED`.
