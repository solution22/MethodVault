/**
 * Method Vault — canonical HTTP security header set for the staff SPA.
 *
 * THIS FILE IS THE SINGLE SOURCE OF TRUTH.
 *   - vite.config.ts serves it on the dev server and on `vite preview`.
 *   - scripts/emit-headers.mjs renders it into deploy/headers/* for production.
 *   - QA asserts the PRODUCTION BUILD against it (plan §10: "CSP asserted against the
 *     production build — dev CSP is not prod CSP, and testing dev is pure false confidence").
 *
 * It lives at the package root, not under src/, so it can never be pulled into the browser bundle.
 *
 * Source: docs/11-integrated-plan.md §8 and §9.
 */

/** The exact CSP from the approved plan. Do not reorder, do not "tidy". */
export const CONTENT_SECURITY_POLICY = [
  // Nothing is allowed unless a directive below says so. There is no fallback hole.
  "default-src 'none'",

  // 'wasm-unsafe-eval' is required to instantiate the libsodium WASM module in the crypto
  // worker (plan §3). It permits WebAssembly compilation ONLY; it does not restore eval()
  // or new Function() for JavaScript.
  "script-src 'self' 'wasm-unsafe-eval'",

  // No 'unsafe-inline'. This is why the styling stack is Tailwind (a real .css file) and not
  // CSS-in-JS — a CSS-in-JS runtime would force 'unsafe-inline' here and hand XSS a free
  // style-injection channel (plan §3). Introducing emotion/styled-components/stitches breaks
  // this line and must be treated as a security regression, not a refactor.
  "style-src 'self'",

  // DELIBERATE. Radix primitives write inline `style="..."` attributes for positioning,
  // measured sizes and animation variables (Popper offsets, --radix-* custom properties).
  // style-src-attr is a strictly narrower relaxation than putting 'unsafe-inline' in
  // style-src: it permits style ATTRIBUTES only, and still forbids inline <style> elements
  // and injected stylesheets. Removing it breaks every Radix overlay; widening it to
  // style-src is not an acceptable substitute.
  "style-src-attr 'unsafe-inline'",

  // 'data:' is EXCLUDED ON PURPOSE. A data: URL is an exfiltration primitive and a bypass for
  // anything that inspects outbound requests, and it lets injected markup render attacker-
  // controlled bytes as an image without ever touching the network. blob: is permitted because
  // decrypted attachment previews (Stage 3+) must be rendered from an in-memory Blob that was
  // produced locally and never left the device. Consequence accepted by the frontend: avatars
  // and all iconography are drawn as inline SVG or CSS, never embedded as data: URIs.
  "img-src 'self' blob:",

  // Same-origin API only. Lead adjudication L4 mounts the API under each app's own origin, so
  // there is no CORS, no third-party cookie, and no allowlisted remote host. Any future entry
  // on this line is a new trust relationship and needs an ADR. There is no analytics endpoint
  // and no error-reporting endpoint — by decision, not by omission.
  "connect-src 'self'",

  "font-src 'self'",

  // The crypto worker and the idle-timer worker are same-origin module workers.
  "worker-src 'self'",

  "frame-ancestors 'none'",
  "base-uri 'none'",
  "object-src 'none'",

  // Native form submission is impossible. Every form in this app calls preventDefault() and
  // posts through fetch(); this directive makes a page-navigating POST — the classic way an
  // injected <form> exfiltrates a password field — fail at the browser.
  "form-action 'none'",

  // Trusted Types. Note there is no `trusted-types` directive naming allowed policies, which
  // means any policy name may be created; src/security/trusted-types.ts installs a `default`
  // policy that REJECTS every string, so the effect is fail-closed rather than permissive.
  "require-trusted-types-for 'script'",
].join('; ');

/**
 * Permissions-Policy. Everything is denied except the three capabilities the product
 * genuinely needs:
 *   - clipboard-write=(self)              CopyButton. Note clipboard-READ is denied, which is
 *                                         precisely why clipboard clearing can only ever be
 *                                         best-effort: we cannot verify what is on the clipboard.
 *   - publickey-credentials-get=(self)    WebAuthn step-up, Slice 1.5.
 *   - cross-origin-isolated=(self)        needed alongside COOP/COEP.
 */
export const PERMISSIONS_POLICY = [
  'accelerometer=()',
  'ambient-light-sensor=()',
  'autoplay=()',
  'battery=()',
  'browsing-topics=()',
  'camera=()',
  'clipboard-read=()',
  'clipboard-write=(self)',
  'cross-origin-isolated=(self)',
  'display-capture=()',
  'encrypted-media=()',
  'fullscreen=()',
  'gamepad=()',
  'geolocation=()',
  'gyroscope=()',
  'hid=()',
  'identity-credentials-get=()',
  'idle-detection=()',
  'local-fonts=()',
  'magnetometer=()',
  'microphone=()',
  'midi=()',
  'otp-credentials=()',
  'payment=()',
  'picture-in-picture=()',
  'publickey-credentials-create=(self)',
  'publickey-credentials-get=(self)',
  'screen-wake-lock=()',
  'serial=()',
  'storage-access=()',
  'usb=()',
  'web-share=()',
  'window-management=()',
  'xr-spatial-tracking=()',
].join(', ');

/**
 * The production header set. Served by the CDN/edge in front of the static bucket.
 *
 * HSTS is included here for completeness and for `vite preview` parity, but in production it
 * MUST be set at the TLS terminator for the apex and every subdomain. `preload` is a one-way
 * door: submitting to the preload list means the registrable domain and all subdomains are
 * HTTPS-only in shipped browsers for a long time. That is the right answer for a credential
 * product, but it needs to be a conscious deployment decision, not a copied header.
 */
export const productionSecurityHeaders: Readonly<Record<string, string>> = Object.freeze({
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,

  // COOP/COEP/CORP. COOP severs the window.opener relationship so a popup cannot reach back
  // into an unlocked tab; COEP require-corp means no cross-origin subresource loads at all,
  // which is already true and is now enforced rather than assumed. Together they give
  // crossOriginIsolated === true, which is a hard prerequisite if the crypto worker ever needs
  // SharedArrayBuffer or unthrottled high-resolution timers.
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',

  // no-referrer, not strict-origin-when-cross-origin. Even the bare origin is a signal we have
  // no reason to emit, and connect-src is 'self' anyway.
  'Referrer-Policy': 'no-referrer',

  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',

  'Permissions-Policy': PERMISSIONS_POLICY,

  'X-Content-Type-Options': 'nosniff',

  // Redundant with frame-ancestors 'none' for modern browsers; retained because it costs
  // nothing and covers the long tail.
  'X-Frame-Options': 'DENY',

  // Legacy XSS auditors are actively harmful (they introduced their own bypasses). Off.
  'X-XSS-Protection': '0',
});

/**
 * Dev-server headers.
 *
 * DEFAULT: byte-identical to production. Run the dev server strict and fix what breaks.
 *
 * ESCAPE HATCH: `MV_DEV_CSP_RELAXED=1 npm run dev` applies exactly two enumerated relaxations,
 * both of which exist only because of Vite's own dev machinery:
 *   1. connect-src must allow the HMR WebSocket.
 *   2. Vite's error overlay writes an inline <style> into a shadow root and assigns innerHTML,
 *      which style-src 'self' and require-trusted-types-for both reject.
 * Nothing else is relaxed, and the relaxed set is never served by `vite preview` or production.
 * Plan §10 is explicit that a dev CSP proves nothing; treat any test run against the relaxed
 * set as evidence of nothing at all.
 */
export function devServerHeaders(relaxed: boolean): Record<string, string> {
  const base = { ...productionSecurityHeaders } as Record<string, string>;
  // HSTS on a plaintext localhost origin is at best inert and at worst pins http://localhost
  // out of existence for other projects. Never send it in dev.
  delete base['Strict-Transport-Security'];

  if (!relaxed) return base;

  base['Content-Security-Policy'] = CONTENT_SECURITY_POLICY
    .replace("connect-src 'self'", "connect-src 'self' ws: wss:")
    .replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
    .replace("; require-trusted-types-for 'script'", '');
  base['X-MV-Dev-Csp'] = 'RELAXED-NOT-REPRESENTATIVE-OF-PRODUCTION';
  return base;
}

/** Headers for `vite preview`, which serves the real production bundle. Never relaxed. */
export function previewServerHeaders(): Record<string, string> {
  const base = { ...productionSecurityHeaders } as Record<string, string>;
  delete base['Strict-Transport-Security'];
  return base;
}
