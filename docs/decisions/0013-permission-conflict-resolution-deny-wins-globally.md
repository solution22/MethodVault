# ADR 0013 — Permission conflict resolution: deny wins globally

Status: Accepted
Date: 2026-08-11
Owners: Backend and Data Architect (author), Security and Cryptography Architect, Frontend and UX Architect, QA/DevSecOps

## Context

`docs/04` step 6 says "apply explicit scope-specific denies" and then adds, in the same document, that "Security must approve explicit-deny semantics". It never says what happens when an allow and a deny both apply to the same subject and the same capability at different scopes. That gap is the whole decision.

Method Vault resolves capabilities over a four-level ancestry — organisation, vault, collection, item — with grants attachable at every level, to users and to groups, some of them time-windowed and some conditional. In that shape, allow/deny conflicts are not an edge case; they are the normal state of any organisation more than a few months old.

Two coherent answers exist and they are genuinely different products:

- **Specificity ordering** — the most specific grant wins, so an allow at item scope overrides a deny at vault scope.
- **Deny wins globally** — a deny anywhere in the ancestry removes those capabilities everywhere below, and no allow can override it.

## Decision drivers

- The system must be **explainable**. `docs/04` requires the UI to show inherited/direct source, group, scope and conditions, and plan §8 calls the effective-access explainer the hardest UX problem in the product. A resolution rule an administrator cannot simulate in their head is a rule that produces incidents.
- The failure that actually happens in credential management is "why could that contractor see that?", not "why couldn't they?". The first is a breach; the second is a support ticket.
- The resolver must be one query and one answer. Plan §6 requires the server to compute per-row masks for a 200-row list; a rule requiring per-capability precedence sorting across an ancestry is materially more expensive and much harder to test.
- Whatever is chosen has to be provable by property test, not only by example.

## Options considered

1. **Specificity ordering (most specific wins).** Familiar from filesystem ACLs and from AWS-style scoped policies. Supports the natural workflow "deny the whole vault, then carve out one item". Rejected: an item-scope allow silently defeating a vault-scope deny is *exactly* the mechanism behind every "why can this contractor see that?" incident. The deny remains visible in the UI, appears to be in force, and is not. Worse, it is order-dependent in a way administrators reliably mis-predict when groups are involved: a user in three groups, one of which has an item-scope allow, quietly beats the deny an administrator placed at organisation scope for offboarding.
2. **Deny wins globally.** Chosen.
3. **Deny wins, with an explicit "override" flag on individual allows.** Rejected: it is specificity ordering with an extra step and a false sense of deliberateness. The flag becomes routine within a quarter, and then the semantics are option 1 with worse ergonomics.
4. **No denies at all — model everything as absence of grant.** Genuinely attractive, and it is the default posture (see below). Rejected as the whole answer: an organisation needs a way to say "this person must not reach this, regardless of what any group grants them", and expressing that by auditing and removing every contributing grant is both racy and unauditable.

## Decision

**Deny wins globally.** A deny at any ancestor scope removes those capabilities at every descendant scope and cannot be overridden by a more specific allow.

Resolution is the nine steps in plan §6, and step 7 is the whole rule in one line:

```
effective = OR(allow masks) & ceiling[member_kind] & ~OR(deny masks)
```

Supporting decisions, each of which is load-bearing:

- **Subject-state checks run before the lattice, not as denies.** An expired membership, a suspended user or a revoked session produces `DENY_ALL` at step 1. Modelling them as deny rows would make "is this person allowed in at all?" a question about grant arithmetic.
- **The default posture is "no grant", not "explicit deny".** Denies are a deliberate instrument, not the way ordinary restriction is expressed. An organisation whose grant table is mostly denies has been configured wrongly, and that is a reviewable signal.
- **Creating or removing a deny requires `manage_access` at the deny's own scope.** You cannot cancel a vault-scope deny by acquiring authority at item scope. This is the mitigation for the cost below, and it is enforced by the resolver, not by the UI.
- **Every deny row carries `actor_id`, `reason_code`, `created_at` and `expires_at`.** `reason_code` is a closed enumeration and `NOT NULL` for denies, enforced by CHECK constraint (`access_grants.grants_deny_is_reasoned`). Free text is deliberately not permitted: an operator would paste a client name into it, and the column is classified plaintext.
- **Denies are first-class rows in `access_grants`, distinguished by `effect`.** `docs/05`'s separate `access_denials` table was folded in (plan R7) so that one indexed query returns both and no code path can forget to consult the second table.
- **Every grant is stamped with the `policy_version` it was authored under**, so a later change to the capability vocabulary cannot reinterpret a stored bitmask.

## Security consequences

- **A revocation cannot be defeated by a forgotten grant.** This is the property the decision exists for. During offboarding, one organisation-scope deny is sufficient and provably sufficient — no audit of item-scope grants is required before it takes effect.
- **The rule is monotone, and that is testable.** Adding an allow never reduces `effective`; adding a deny never increases it. Both are fast-check properties, and StrykerJS mutation testing runs against the resolver at an 85% threshold precisely because a resolver bug is invisible in normal use.
- **The explainer can be honest.** A capability is denied by exactly one visible mechanism — a deny row at a named scope, created by a named actor, for a named reason — rather than by the outcome of a precedence sort.
- **Deny does not un-reveal.** A deny blocks *future* envelope retrieval and removes wrapped copies. Anyone who ever held the key could have cached the plaintext. Rotation of the underlying credential is the only real control, prioritised by `exposure_events` (ADR 0012, plan R11). Nothing in this ADR should be read as containment.
- **Authorisation without keys is inert, and vice versa.** Inserting a grant row directly by SQL confers no ability to decrypt anything (Slice 1 criterion 16), and holding a key without a grant confers no ability to fetch it. The two controls are independent, which is why an authorisation bug is not automatically a disclosure.

## Operational consequences

- **You cannot carve an exception under a deny.** This is the real cost, and it will be felt. "Deny the whole Production vault for contractors, except this one API key" is not expressible. The supported alternatives are: restructure the scope (move the exception into a collection or vault that is not under the deny), narrow the deny to the specific capabilities in question, or remove the deny and rely on the absence of a grant.
- Denies must be **surfaced prominently** — in the resource view, in the person view, and inline when an action is blocked — because a deny that is in force but invisible is how administrators come to believe specificity ordering is in effect.
- Denies **expire**. A permanent deny placed for a two-week engagement becomes an unexplained blocker a year later; `expires_at` is present on every deny for that reason.
- Support runbooks need one added step: before adding an allow, check for an ancestor deny, because adding the allow will appear to do nothing.

## Test evidence required

- Every row of the authorisation matrix asserted at **both** unit and API level. A resolver returning "deny" while the endpoint returns data is precisely the false confidence `docs/10` warns about.
- Explicit conflict cases: allow at item scope + deny at vault scope → denied; allow via group + deny direct → denied; allow direct + deny via group → denied; deny at organisation scope + allow at every descendant → denied everywhere.
- Property tests (fast-check, 10k runs nightly): monotonicity in both directions; `resolve` and `explain` agree on every generated input; the answer is independent of grant insertion order.
- Differential test: the `caps` mask on every list row matches `GET /access/effective` for the same subject and resource, over 500 random pairs (Slice 1 criterion 24).
- Subject-state gating is proven to short-circuit: an expired membership denies at T+1s under the injectable clock, with no real waiting and with no deny row present (Slice 1 criterion 23).
- Creating or removing a deny without `manage_access` **at that deny's scope** returns 403, including when the actor holds `manage_access` at a descendant scope.
- The reserved capability bit cannot appear in any grant: `access_grants.grants_no_reserved_bits` rejects it at the database, and `assertCapabilityMask` rejects it in the contract.

## Migration/rollback

No grants exist, so there is nothing to migrate. Reversing this decision later is not a configuration change: every issued deny would need individual review, because a deny authored under "deny wins globally" was written by someone who believed no allow could override it. A superseding ADR plus a per-row re-evaluation would be required, and the safe order is to convert denies to scope restructuring first and change the rule second.

## Open questions

- Should a deny be expressible with a **capability subset** in the UI, or only as a preset? The schema supports any mask; the UI has not been designed, and offering the full 16-bit surface may produce denies nobody can reason about.
- Is there a legitimate need for a **time-boxed allow that survives a deny** — for example, an incident-response break-glass? Currently no. If one emerges, the right shape is almost certainly a separate, heavily audited break-glass mechanism with its own approval path, not a hole in this rule.
- Ceilings per `member_kind` are code constants in `@mv/policy/presets` and deliberately have no database column. If a client ever needs to *tighten* a ceiling for its own organisation, that needs a design that does not reintroduce a DB-writable policy surface.
