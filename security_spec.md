# KaridesHane Security Specification

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every document in `users`, `colonies`, `breedingLogs`, `inventoryItems`, and `transactions` is owned by a single verified user (`userId == request.auth.uid`). No user may read, list, create, update, or delete another user's records.
2. **Verified Identity Mandate**: All write operations require `request.auth != null && request.auth.token.email_verified == true`.
3. **Referential Integrity**: A `breedingLogs` document cannot be created unless `colonyId` references an existing `colonies` document owned by `request.auth.uid`. A `transactions` document with a non-empty `colonyId` must reference an existing `colonies` document owned by `request.auth.uid`.
4. **Financial Direction Integrity**: `sale_livestock` and `sale_consumable` transactions must have `direction == "income"`. All purchase/expense transaction types must have `direction == "expense"`.
5. **Terminal State Locking**: Once a `breedingLogs` document reaches `status == "completed"`, it is locked from further updates.
6. **Immutable Ownership & Temporal Integrity**: `userId`, `createdAt`, `colonyId` (on breedingLogs), and `itemType` (on inventoryItems) cannot be altered after creation. `createdAt` and `updatedAt` must strictly equal `request.time`.

## 2. The Dirty Dozen Malicious Payloads (All Must Return PERMISSION_DENIED)
1. **Identity Spoofing on Create**: Creating a colony with `userId: "other-user-uid"` while signed in as `"alice-uid"`.
2. **Shadow Field Injection**: Creating a colony with all valid fields plus an undeclared field `isAdmin: true`.
3. **Unverified Email Write**: Creating an inventory item while `request.auth.token.email_verified == false`.
4. **Orphaned Breeding Log**: Creating a breedingLog pointing to a non-existent `colonyId: "ghost-tank-999"`.
5. **Cross-Tenant Colony Reference**: Creating a breedingLog pointing to a valid `colonyId` owned by another user.
6. **Terminal State Reopen**: Updating a `breedingLogs` document whose existing `status == "completed"` back to `"growing"`.
7. **Timestamp Forgery**: Creating a transaction with a client-supplied past timestamp instead of `request.time`.
8. **Ownership Hijack on Update**: Updating a colony's `userId` to another UID.
9. **Path ID Poisoning**: Creating a document at `/colonies/invalid$id!with*spaces` or a >128 char ID.
10. **Denial of Wallet Oversized String**: Creating a colony with a 5,000-character `notes` field (limit 400).
11. **Financial Direction Mismatch**: Creating a `sale_livestock` transaction with `direction: "expense"` or negative `totalAmount: -500`.
12. **Blanket Query Scraping**: Listing `/colonies` without filtering by `where('userId', '==', auth.uid)`.
