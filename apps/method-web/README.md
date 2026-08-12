# `@mv/method-web` — Method Vault staff SPA

Origin: `app.methodvault.<domain>`. Vite 7 + React 19 + TypeScript strict. Static build, **no SSR**,
**no service worker**.

> **Status: Slice 1, wave 1 — SHELL ONLY.**
> No API calls. No cryptography. No envelope handling. No policy logic. Nothing has been installed
> (`npm install` was deliberately not run), so **this has never been built, served, linted,
> typechecked or rendered.** Treat every claim below as intent, not as verified behaviour.

## Running it (once dependencies exist)

```bash
npm run dev            # strict production CSP on the dev server
npm run dev  # with MV_DEV_CSP_RELAXED=1 for Vite's HMR socket and error overlay only
npm run build          # tsc --noEmit && vite build
npm run preview        # production bundle + production headers — the surface to test CSP against
npm run check:headers  # fails if deploy/headers/* is stale relative to security-headers.ts
```

## Where the security-relevant code is

| Concern | File | One-line summary |
|---|---|---|
| HTTP headers | `security-headers.ts` | Single source of truth; rendered into `deploy/headers/*` |
| No secrets in URLs | `src/app/search-params.ts` | `safeSearch()` — the only place search params are parsed |
| Entropy tripwire | `src/security/entropy-guard.ts` | Dev-only; watches the address bar and the History API |
| No service worker | `src/security/no-service-worker.ts` | Poisons `register`, removes strays, purges Cache Storage |
| Trusted Types | `src/security/trusted-types.ts` | Claims `default` and rejects every string |
| Secret boundary | `src/secret-boundary/` | Nominal type; `JSON.stringify` / interpolation / clone all throw |
| Persistence | `src/platform/persistence-allowlist.ts` | The only module allowed to touch storage. Stores one boolean |
| Lock machine | `src/lock/machine.ts` | Pure reducer. Nothing enters `unlocked` except a successful unlock |
| Idle timing | `src/lock/idle-timer.worker.ts` | Off the main thread, because background tabs throttle timers |
| Cross-tab | `src/lock/broadcast.ts` | Lock-ward messages only; no unlock message type exists |
| Error handling | `src/components/ErrorBoundary.tsx` | Emits a code and a correlation id. Never a message or stack |
| Clipboard | `src/secret-ui/CopyButton.tsx` | The only module touching `navigator.clipboard` |
| Injectable clock | `src/lib/clock.ts` | The only module allowed to call `Date.now()` |
| Lint bans | `eslint.config.js` | Persistence, eval sinks, telemetry, CSS-in-JS, `Math.random`, devtools |

## Reading order for a reviewer

1. `security-headers.ts` and `deploy/headers/README.md` — the perimeter.
2. `eslint.config.js` — every ban, each with the reason written next to it.
3. `src/secret-boundary/secret.ts` — what the `Secret` type guarantees, and explicitly what it does
   not.
4. `src/lock/machine.ts` — the state machine, with the two invariants a reviewer should verify by
   reading.
5. `src/secret-ui/` — reveal, copy, read-aloud. This is where disclosure actually happens.
6. `src/types/pending.ts` — everything owed by `@mv/contracts` and `@mv/crypto`, at the bottom.

## Deviations from the mockups

Recorded at the top of the file that implements each one:

- Contrast corrections (five, with measured ratios): `src/styles/tokens.css`.
- "Launch & autofill" → "Launch site", "Use only" → "Copy only", clipboard best-effort labelling,
  step-up before reveal, read-aloud added: `src/routes/vaults/VaultDetailScreen.tsx` and
  `src/routes/vaults/NewItemWizard.tsx`.
- Photographic avatars → initials (because `img-src` excludes `data:` and permits no third party):
  `src/components/ui/Avatar.tsx`.
- Name-ordered server pagination → client-side name sort with disclosure:
  `src/routes/vaults/VaultsListScreen.tsx`.

## Accessibility

WCAG 2.2 AA is a merge gate (plan §8), and axe covers only 30–40% of AA. The criteria that were
designed around rather than tested for afterwards:

- **3.3.8** paste works in every secret field, with a dev assertion that nothing blocks it.
- **2.4.11** the auto-lock warning is an in-flow banner, never an overlay or a modal.
- **2.5.8** 32px targets for copy and reveal, above the 24px minimum.
- **1.4.1** every status is icon + text; `<StatusBadge>` throws in dev if given no label.
- Revealed glyphs are `aria-hidden`; the live region announces a **count**, never characters.
- **Read secret aloud** (D6) speaks phonetically, through a dedicated element, so no live-region
  string contains a substring of the secret.

A manual keyboard + NVDA/VoiceOver pass by a non-author is still required and has **not** happened.

## Things this app must never grow

- A service worker, a PWA manifest, or workbox.
- CSS-in-JS. It would force `style-src 'unsafe-inline'`.
- Third-party error reporting or analytics. There is no origin in `connect-src` to reach one.
- `persistQueryClient`, `broadcastQueryClient`, or production devtools.
- `/portal/*` routes. The portal is a separate origin (`apps/portal`).
- Any import of `@mv/policy/engine` or `@mv/policy/presets`. The client never computes capabilities.
