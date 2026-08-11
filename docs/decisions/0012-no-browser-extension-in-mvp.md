# ADR 0012 — No browser extension in MVP; `autofill` removed, `Use only` becomes `Copy only`

Status: Accepted
Date: 2026-08-11
Owners: Product (decision), Security and Cryptography Architect, Frontend and UX Architect, QA/DevSecOps

## Context

`docs/00` defers the browser extension from MVP. `docs/00` and `docs/04` nevertheless both list `autofill` as a first-class capability, `docs/04` defines a `Use only` preset whose stated intent is "autofill/use without reveal; no export", and `docs/01` instructs implementers to "prefer autofill/use-only permissions over reveal". `docs/10` relies on the same idea, listing "prefer use-only" as the mitigation for the High-impact risk "revoked user retains revealed password".

All four specialist roles independently identified this as a contradiction. A web page cannot type credentials into another origin. Without an extension (or a native/desktop agent, also deferred), autofill does not exist, and a user either obtains the plaintext — which is a reveal by any other name — or cannot use the credential at all.

Shipping a capability that cannot be enforced creates a false security guarantee: an administrator granting `Use only` would reasonably believe the grantee cannot learn the secret, and would be wrong.

The user was asked to rule (plan decision D1) and directed that the browser extension be left out.

## Decision drivers

- A capability the product cannot enforce must not appear in the permission model.
- `docs/01` principle 12 and the product's client-facing claims depend on the permission vocabulary meaning what it says.
- The offboarding/rotation story (`docs/04`, `docs/10`) currently rests on a control that does not exist.
- A later extension must not collide with an existing policy version's capability numbering.

## Options considered

1. **Pull the browser extension into MVP.** Makes `autofill` and `Use only` real, and is also the only route to a meaningful mitigation for the malicious-code-delivery risk (ADR 0011). Cost: a large new surface — extension store review, a second update channel, cross-browser support, native messaging, and its own threat model — during a slice sequence whose purpose is to prove the cryptographic boundary.
2. **Keep `autofill` in the capability set as a no-op**, to be implemented later. Rejected: an unenforceable capability in a live policy is worse than an absent one, and grants issued against it would need reinterpretation when the extension ships.
3. **Remove `autofill`; keep `copy_secret` and `reveal_secret` as separate capabilities; rename the preset.** Chosen.
4. **Remove `autofill` and `copy_secret` and delete the preset entirely** (Frontend's position, on the grounds that clipboard access is reveal-equivalent so the distinction is cosmetic). Rejected by the Security Architect: the two remain meaningful as distinct audit signals feeding rotation triage, as a shoulder-surfing control, and as friction against bulk manual exfiltration — copy is one-at-a-time and rate-limitable, whereas reveal-plus-screenshot is bulk.

## Decision

The browser extension is **out of MVP**.

- `autofill` is **removed** from the capability set, which becomes **16 capabilities**. The enum identifier is **reserved** so that a future extension cannot collide with a capability number already baked into an issued `policy_version`.
- The preset `Use only` is renamed **`Copy only`**. Seven presets remain.
- `copy_secret` and `reveal_secret` both survive as distinct capabilities, per option 3.
- A "launch site and copy" affordance may exist in the UI. It grants **no capability of its own** and audits identically to a reveal.
- `docs/01`'s "prefer autofill/use-only permissions over reveal" is corrected to "prefer copy over reveal; **neither prevents disclosure**".
- `docs/10`'s "prefer use-only" mitigation for "revoked user retains revealed password" is struck. **Credential rotation is the only control**, prioritised by `exposure_events`.

## Security consequences

- **The permission vocabulary becomes honest.** No preset now implies a protection the platform cannot deliver.
- **Offboarding depends entirely on rotation.** Any departing principal who held `copy_secret`, `reveal_secret`, `view_totp` or `export`, or who held a wrapped key at any time, requires the underlying credential to be rotated. `exposure_events` turns this from a blanket rule into a prioritised one: exposed items must rotate with no waiver; key-held-but-never-exposed items should rotate with a recorded approver.
- **`Copy only` and `View` differ only by on-screen display.** Both receive class-3 envelopes. The difference is audit signal, shoulder-surfing exposure and rate-limitability — not confidentiality. Neither the UI nor the client-facing security statement may imply otherwise.
- **Per-field withholding still bites, but one level up.** Class-3 envelopes are withheld from readers holding neither `copy_secret` nor `reveal_secret` (metadata-only readers). `Copy only` holders receive them.
- **The malicious-code-delivery residual risk is unchanged and unmitigated.** The extension was the only route to a meaningful mitigation; remaining in the browser leaves reproducible builds, published artefact hashes, two-person deploy approval and strict CSP as partial controls only. This makes plan decision **D2** (written acceptance of that residual risk) more pressing, not less. See ADR 0011.

## Operational consequences

- Method staff and clients must be told, in the client-facing security statement, that Method Vault does not autofill and that copying a credential exposes it.
- Support and onboarding material must not describe a "use without seeing" workflow.
- Offboarding runbooks must lead with credential rotation rather than access revocation.
- Reinstating the extension later is a capability-set change and therefore a new `policy_version` plus a superseding ADR — not a configuration change.

## Test evidence required

- The capability enum contains exactly 16 members; `autofill` is absent and its identifier is reserved. Asserted by the 7 × 16 preset matrix snapshot test, so any change fails CI and forces Security review.
- No preset grants `autofill`; no code path references it.
- A reader holding neither `copy_secret` nor `reveal_secret` receives **zero class-3 envelope bytes** across an entire session (Slice 1 acceptance criterion 18, proxy-level assertion).
- A `Copy only` holder **does** receive class-3 envelopes and a copy action writes an `exposure_event` synchronously, inside the operation's transaction.
- Authorisation-matrix rows AZ-030/031/032 are rewritten against `Copy only` semantics; the withholding assertion targets metadata-only readers.
- Offboarding: removing a principal who ever held `copy_secret` on an item flags that item as must-rotate with no waiver available.

## Migration/rollback

Nothing to migrate — no code, no schema and no issued grants exist. Rollback means adopting option 1, which requires a superseding ADR, a new `policy_version` introducing `autofill` at its reserved identifier, a reinstated preset definition, and re-evaluation of every grant issued under the earlier version.

## Open questions

- Does Method Digital want the "launch site and copy" affordance at all, or is a plain copy button preferable? (UX only; no security consequence, since both audit as exposure.)
- Is a desktop shell (Tauri) wanted at Stage 6 for memory hygiene and OS-keychain device keys? It does **not** provide autofill and does not reopen this decision.
- Timing for reinstatement: an extension is the prerequisite for both real `autofill` and any meaningful mitigation of ADR 0011. Worth a post-MVP roadmap slot.
