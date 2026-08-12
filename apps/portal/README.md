# `@mv/portal` — placeholder, deliberately empty

**Nothing is built here in Slice 1.** This package exists to reserve the second origin and to make
the boundary visible in the repository from the first commit.

## Why a separate origin, not a `/portal/*` route

Plan amendment **R5**, raised independently by Frontend, Security and QA, and adopted:

> Strike "client portal web client **or** portal route boundary". It must be a **separate origin** —
> cookies are host-scoped, paths are not a boundary. Ambiguity here determines repo shape, cookie
> design and blast radius, and is expensive to reverse after Stage 3.

Plan §8, in full:

- `app.methodvault.<domain>` and `portal.methodvault.<domain>`, sharing packages.
- A portal XSS must not reach staff cookies, storage or the staff crypto worker.
- CSP, WAF and rate limits tighten independently per surface.
- It structurally forces the API to authorise by **session-derived membership** rather than by
  route — `/portal/*` and `/vaults/*` hitting the same endpoint are indistinguishable except by the
  caller's membership.

Costs accepted: two builds, two IdP registrations, a duplicated shell, and two logins for anyone who
holds both a Method membership and a client membership.

## Obligations that already apply, before any code exists

| Obligation | Source |
|---|---|
| Reserve the DNS name and the TLS certificate **now** | plan §8 |
| No `Set-Cookie` anywhere in the product may carry a `Domain` attribute — cookies must be host-only, from Slice 1 | plan §8, criterion 27 |
| WebAuthn RP ID is the **registrable domain**, so one passkey works across both surfaces | plan §8 |
| Portal sessions are 4 h idle / 8 h absolute (staff are 8 h / 12 h) | plan §3 |
| The E2E suite needs a **two-origin fixture** from the first commit | plan §10 |
| Criterion 27 requires the portal origin to be **reserved** and asserted as such | plan §14 |

## What the portal will be (Stage 4)

Routes, from plan §8:
`/portal/{overview,passwords,collections,shared,team,requests,security,activity,support}`

It shares `packages/crypto`, `packages/contracts` and the design tokens with the staff app, and
duplicates the shell. It must **never** import `@mv/policy/engine` or `@mv/policy/presets` — the
same rule that applies to `apps/method-web`, enforced three ways (package `exports` map,
dependency-cruiser, bundle scan).

## If you are about to add a portal route to `apps/method-web`

Don't. `apps/method-web` has a `/portal/$` catch-all that renders a wrong-origin explainer for
exactly this reason. Adding real portal routes there would collapse the boundary this package
exists to hold open, and it would do so silently — everything would appear to work.
