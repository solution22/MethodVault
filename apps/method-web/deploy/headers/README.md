# Production security headers

**Source of truth: `apps/method-web/security-headers.ts`.** Every file in this directory is
generated from it by `npm run emit:headers`. `npm run check:headers` fails if they are stale, and
that check belongs in the PR lane.

Do not edit these files. Edit `security-headers.ts` and regenerate.

| File | For |
|---|---|
| `_headers` | Cloudflare Pages / Netlify static hosting |
| `nginx-security-headers.conf` | `include` from the `server {}` block in front of the bucket |
| `cloudfront-response-headers-policy.json` | AWS CloudFront response-headers policy (the target topology, plan §3) |

## The header set, and why each line is there

```
default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self';
style-src-attr 'unsafe-inline'; img-src 'self' blob:; connect-src 'self'; font-src 'self';
worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none';
form-action 'none'; require-trusted-types-for 'script'
```

Two lines usually get questioned in review, so the answers are written down:

**`style-src-attr 'unsafe-inline'` is deliberate.** Radix primitives write inline `style="…"`
attributes for Popper positioning, measured sizes and their `--radix-*` custom properties. Removing
this breaks every overlay in the product. It is strictly narrower than putting `'unsafe-inline'` in
`style-src`: it permits style **attributes** only, and still forbids inline `<style>` elements and
injected stylesheets. Widening `style-src` instead is not an acceptable substitute, and neither is
introducing CSS-in-JS — which would force it (plan §3).

**`img-src` excludes `data:` on purpose.** A `data:` URL is an exfiltration primitive, a bypass for
anything inspecting outbound requests, and a way for injected markup to render attacker-controlled
bytes without touching the network. `blob:` is permitted because decrypted attachment previews
(Stage 3+) must render from an in-memory Blob produced locally. The consequence, accepted by the
frontend: avatars and all iconography are inline SVG or CSS, never embedded data URIs.

Also worth knowing:

- **No `trusted-types` directive names allowed policies**, so any policy name may be created. That
  is why `src/security/trusted-types.ts` claims `default` at boot and defines it to reject every
  string — the effect is fail-closed rather than permissive. If a named policy is ever genuinely
  needed, add a `trusted-types` directive at the same time.
- **`connect-src 'self'`** is possible because Lead adjudication L4 mounts the API under each app's
  own origin. There is no CORS, no third-party cookie, no analytics endpoint and no error-reporting
  endpoint. Any future host on that line is a new trust relationship and needs an ADR.
- **`form-action 'none'`** means an injected `<form>` cannot exfiltrate a password field by
  navigating. Every form in the app calls `preventDefault()` and posts via `fetch`.
- **COEP `require-corp`** gives `crossOriginIsolated === true`, a prerequisite if the crypto worker
  ever needs `SharedArrayBuffer` or unthrottled high-resolution timers.
- **HSTS `preload` is a one-way door.** Submitting the registrable domain to the preload list makes
  it HTTPS-only in shipped browsers for a long time, for the apex and every subdomain — including
  the portal origin. Correct for this product; must still be a conscious deployment decision.

## Dev vs production

`vite dev` serves the **production set by default**. `MV_DEV_CSP_RELAXED=1 npm run dev` applies
exactly two enumerated relaxations, both caused by Vite's own machinery (the HMR WebSocket, and the
error overlay's inline `<style>` / `innerHTML`), and marks the response with
`X-MV-Dev-Csp: RELAXED-NOT-REPRESENTATIVE-OF-PRODUCTION`.

`vite preview` serves the real production bundle with the real production headers and is the
surface the CSP conformance test must use. Plan §10: *"CSP asserted against the production build —
dev CSP is not prod CSP, and testing dev is pure false confidence."*

## What must also be true at the edge, and is not in these files

- **No `Set-Cookie` may carry a `Domain` attribute** (Slice 1 criterion 27). Host-only cookies are
  what keep the staff origin and the portal origin genuinely separate.
- The portal origin must be **reserved from Slice 1** even though `apps/portal` is empty. Plan §8:
  retrofitting origins after cookies exist is usually done wrong.
- Static assets should be served with `Cache-Control: public, max-age=31536000, immutable` for
  hashed filenames and `no-store` for `index.html`, so a compromised bundle cannot be pinned in a
  CDN or browser cache longer than one deploy.
