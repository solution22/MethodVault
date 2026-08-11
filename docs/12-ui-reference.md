# UI Reference — extracted from the supplied sample screens

Status: Reference. Derived by the Lead from the seven mockups in `docs/sample screens/` (supplied 2026-08-11).
These are **visual intent**, not a contract. Where a mockup and an approved decision disagree, the decision wins — see §5.

## 1. Screens supplied

| # | Screen | Route | Slice |
|---|---|---|---|
| 1 | Vault control centre (dashboard) | `/home` | Stage 2 |
| 2 | Vaults directory | `/vaults` | Slice 1 (reduced) |
| 3 | Clients directory | `/clients` | Stage 4 |
| 4 | Teams & Access | `/access/teams` | Stage 2 |
| 5 | Access Requests | `/requests` | Stage 5 |
| 6 | Vault detail — credential list + detail panel | `/vaults/:vaultId` | Slice 1 (reduced) |
| 7 | Add credential (4-step wizard) | `/vaults/:vaultId/items/new` | Slice 1 (reduced) |

The nav matches `docs/00` exactly: Home, Vaults, Clients, Teams & Access, Requests, Activity, Security. Collapsible sidebar, Method Digital wordmark pinned bottom-left.

## 2. Visual language

- **Dark theme throughout.** Near-black canvas (~`#0B0F1A`), raised cards (~`#141A28`), hairline borders (~`#1F2937`).
- **Accent:** violet/indigo (~`#7C5CFF`) for primary actions, active nav, selected rows, progress arcs.
- **Status colours:** green = strong/healthy/active, amber = needs review/rotation due/elevated, red = high risk/restricted/high sensitivity, neutral grey = not shared/not invited.
- **Type:** geometric sans (Inter or similar). Page title ~30px, card title ~15px semibold, body ~13–14px, table labels ~12px uppercase-ish.
- **Layout:** 240px sidebar · fluid main column · 320–360px right-hand detail drawer that opens over content with a close X. The drawer is the dominant pattern on screens 2, 3, 4, 5, 6.
- **Density:** stat tiles in a 4-up row under the page header; card grids at 3-up; tables with avatar stacks (`+N` overflow), inline permission chips and a right-aligned `⋮` action menu.
- **A dark theme does not remove the contrast obligation.** Every status is icon **plus** text, never colour alone (`docs/07`), and the amber/red used for text must clear 4.5:1 against the card background — several of the mockup's status pills will need their foreground lightened to pass.

## 3. Patterns worth keeping

- **Secret field** (screen 6): username with a copy affordance; password rendered as dots with reveal (eye) and copy buttons side by side; TOTP shown as a live code with a countdown ring. Reveal and copy must be separately capability-gated and both write an `exposure_event`.
- **"Encrypted on this device"** and *"The credential will be encrypted before it leaves this device"* (screen 7). Keep this copy — it is accurate and it is the product's core claim stated where the user can see it.
- **Effective permissions strip** (screen 7 summary panel) and the `Inherited` / `Direct` badges (screen 4) are early forms of the effective-access explainer in `docs/11` §8. Build them against the server's nine-step trace, not from client-side computation.
- **Security checks list** on an access request (screen 5): identity verified / passkey enrolled / client owner confirmed / second approval required. Maps directly onto the two-person approval and step-up model.
- **Risk pills** on requests (Standard / Elevated / High risk) and **duration** (Permanent / 4 hours / 7 days / 30 minutes) map onto time-bounded grants.
- **Ownership selector** (screen 7): Client-owned / Method-managed / Method-owned — matches `docs/00`.
- **Item types** (screen 7): Login, API key, Secure note, Licence, Server. Matches `docs/00` minus recovery-code and TOTP as standalone types; TOTP appears as a *field* on a login, which is the better model.

## 4. Data-shape notes for whoever builds these

- Every vault name, collection name, client name, credential name, username and URL visible in these mockups is **class 1 or class 2 ciphertext** decrypted client-side after unlock. None of it can be sorted or filtered server-side by name. Vault/client/collection counts are small enough to fetch whole and sort in the client (`docs/11` §7 ceilings).
- Counts, health percentages, "last used"/"last activity" timestamps, item type, sensitivity and rotation-due are **plaintext operational** columns and may be server-sorted and server-paginated.
- Security-health scores (94/100, "472 strong / 9 weak / 21 due for rotation") are **computed client-side** from decrypted material and must never be persisted server-side.
- The Live activity feed shows item names — fine in-app, because the client holds the keys. **Notification emails must never contain a vault or item name** (decision D8).
- Avatar images, display names and email addresses are plaintext.

## 5. Conflicts with approved decisions — mockups must change

1. **"Launch & autofill" button (screen 6) and the "Allow autofill" toggle (screen 7) must be removed.** Autofill requires the browser extension, which is out of MVP (decision D1, ADR 0012). A web page cannot type into another origin. Replace with a "Launch site" affordance that opens the URL and copies the password, labelled as such, audited as an exposure.
2. **"Use only" must be relabelled "Copy only"** everywhere it appears — screens 1, 4, 5, 7. Under MVP semantics the holder *can* obtain the plaintext; the preset limits on-screen reveal and export, not disclosure.
3. **"Allow password reveal for Use only" (screen 7)** becomes "Allow password reveal" under the Copy only preset, and the helper text must not imply the credential is unreadable without it.
4. **Clipboard copy must be labelled best-effort.** Any "clears in 30 seconds" affordance needs wording that does not promise more than the browser can deliver.
5. **Screen 6's reveal control needs a step-up path.** Revealing is Tier-1 step-up (`docs/11` §9); the mockup shows a bare eye icon.
6. **Add a "Read secret aloud (character by character)" action** to the secret detail (decision D6). It is keyboard-reachable, step-up-gated and audited, and is the only way a screen-reader user can obtain a secret given revealed glyphs are `aria-hidden`.
7. **Pagination on the vaults list (screen 2, "Showing 6 of 22")** cannot be server-side name-ordered. Keyset pagination on `updated_at` is fine; name sort is client-side after decrypt.

## 6. Slice 1 subset

Slice 1 builds screens 2, 6 and 7 in stripped form — one vault, no sharing, no client column, no access groups, no health scoring, no collections sidebar — plus sign-in, device enrolment, `/locked` and a read-only activity list. The visual language above applies from the first component so the later stages are infill rather than rework.
