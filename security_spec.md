# Security Specification — FolioDesk Firestore Isolation

## 1. Data Invariants
1. **Strict Ownership**: Every document under `/users/{userId}` and `/users/{userId}/outputs/{outputId}` can only be read, listed, created, updated, or deleted when `request.auth != null`, `request.auth.token.email_verified == true`, and `request.auth.uid == userId`.
2. **Parent Existence (Master Gate)**: Creating a document under `/users/{userId}/outputs/{outputId}` requires the parent `/users/{userId}` document to exist.
3. **Immutable Ownership & Timestamps**: `uid` / `userId` and `createdAt` cannot be modified after creation, and all `createdAt` / `updatedAt` timestamps must match `request.time`.
4. **No Binary Bloat or Shadow Fields**: Every write enforces `keys().hasAll(...)` and `keys().hasOnly(...)`, caps string lengths and list sizes, and forbids raw binary PDFs or oversized arrays in Firestore.
5. **PII Isolation**: User emails and display names live exclusively inside `/users/{userId}`, which rejects reads from any user other than `userId`.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Fail with PERMISSION_DENIED)
1. Unauthenticated read of `/users/alice/outputs/out-1` (`request.auth == null`).
2. Cross-user `get` by `bob` reading `/users/alice/outputs/out-1`.
3. Cross-user `list` by `bob` querying `/users/alice/outputs`.
4. Unverified email (`email_verified: false`) attempting `create` on `/users/alice/outputs/out-1`.
5. Identity spoofing: `bob` creating `/users/bob/outputs/out-1` with `userId: "alice"`.
6. Ghost field ("Shadow Update") injecting `isAdmin: true` into `/users/alice` or `/users/alice/outputs/out-1`.
7. Oversized `outputId` (> 128 chars or containing slashes/invalid chars) targeting `/users/alice/outputs/...`.
8. Oversized `title` (> 240 chars) or `summary` (> 1000 chars) denial-of-wallet payload.
9. Unbounded `sourceFiles` list (> 20 items) or non-string first element `[123]`.
10. Backdated/forged `createdAt` timestamp not equal to `request.time`.
11. Modifying immutable `createdAt` or `userId` during `update` on `/users/alice/outputs/out-1`.
12. Cross-user `delete` by `bob` attempting to delete `/users/alice/outputs/out-1` or `/users/alice`.
