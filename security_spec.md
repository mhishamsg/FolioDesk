# Security Specification — FolioDesk Firestore Isolation

## 1. Data Invariants
1. **Strict Ownership**: Every document under `/users/{userId}`, `/users/{userId}/outputs/{outputId}`, and `/users/{userId}/integrations/{integrationId}` can only be accessed when `request.auth != null`, `request.auth.token.email_verified == true`, and `request.auth.uid == userId`.
2. **Parent Existence (Master Gate)**: Creating documents under `/users/{userId}/outputs/{outputId}` or `/users/{userId}/integrations/{integrationId}` requires the parent `/users/{userId}` document to exist.
3. **Immutable Ownership & Timestamps**: `uid` / `userId` and `createdAt` cannot be modified after creation, and all `createdAt` / `updatedAt` timestamps must match `request.time`.
4. **No Binary Bloat or Shadow Fields**: Every write enforces `keys().hasAll(...)` and `keys().hasOnly(...)`, caps string lengths and list sizes, and forbids raw binary PDFs or oversized arrays in Firestore.
5. **Encrypted Credential Storage Only**: `/users/{userId}/integrations/{integrationId}` (`integrationId in ['wordpress', 'ghost', 'webflow', 'shopify', 'beehiiv', 'hashnode', 'blogger']`) stores only AES-256-GCM encrypted ciphertext (`encryptedSecret` or legacy `encryptedPassword`, `iv`, `authTag`, `keyVersion`), normalized HTTPS `siteUrl`, `siteHost`, and non-secret connection identifiers — never plaintext Application Passwords or unencrypted API tokens — and disallows `list` queries.
6. **PII Isolation**: User emails, display names, and publishing integration records live strictly under `/users/{userId}`, rejecting reads from any user other than `userId`.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Fail with PERMISSION_DENIED)
1. Unauthenticated read of `/users/alice/outputs/out-1` or `/users/alice/integrations/wordpress` (`request.auth == null`).
2. Cross-user `get` by `bob` reading `/users/alice/outputs/out-1` or `/users/alice/integrations/ghost`.
3. Cross-user `list` by `bob` querying `/users/alice/outputs` or any `list` on `/users/alice/integrations`.
4. Unverified email (`email_verified: false`) attempting `create` on `/users/alice/integrations/wordpress`.
5. Identity spoofing: `bob` creating `/users/bob/integrations/shopify` with `userId: "alice"`.
6. Ghost field ("Shadow Update") injecting `plaintextPassword`, `apiToken`, or `isAdmin: true` into `/users/alice/integrations/webflow`.
7. Arbitrary `integrationId` other than the 7 allowed providers (`wordpress`, `ghost`, `webflow`, `shopify`, `beehiiv`, `hashnode`, `blogger`) or mismatched `platform` field.
8. Non-HTTPS `siteUrl` (e.g., `http://internal.local` or `javascript:alert(1)`) written to `/users/alice/integrations/ghost`.
9. Oversized `encryptedSecret` (> 2048 chars) or `accountLabel` (> 160 chars) denial-of-wallet payload.
10. Backdated/forged `createdAt` timestamp not equal to `request.time`.
11. Modifying immutable `createdAt` or `userId` during `update` on `/users/alice/integrations/wordpress` or `/users/alice/outputs/out-1`.
12. Cross-user `delete` by `bob` attempting to delete `/users/alice/integrations/beehiiv` or `/users/alice/outputs/out-1`.
