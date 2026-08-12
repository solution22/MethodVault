/**
 * Trusted Types — the enforcement half of `require-trusted-types-for 'script'`.
 *
 * The CSP directive makes the browser reject a plain string at every DOM XSS sink (innerHTML,
 * outerHTML, insertAdjacentHTML, script.src, script.text, iframe.srcdoc, eval-family). But the
 * CSP does NOT include a `trusted-types` directive naming allowed policy names, which means any
 * script can create a policy — including a policy called `default`, which the browser
 * automatically applies to every unmarked string.
 *
 * So the question is not "will Trusted Types be enforced" but "who gets to define `default`
 * first". This module claims it at boot, before any application or vendor code runs, and defines
 * it to REJECT EVERYTHING. Result: a sink that would have been silently coerced now throws, and
 * the throw carries a report we can see.
 *
 * If a genuine need for an HTML sink ever appears — it should not; React does not need one for
 * anything this product renders — it goes through a named, reviewed policy, never through
 * `default`, and it gets a `trusted-types` directive added to the CSP to close the hole this
 * module is currently plugging by squatting.
 */

export interface TrustedTypesViolation {
  readonly sink: 'createHTML' | 'createScript' | 'createScriptURL';
  readonly atMs: number;
}

const violations: TrustedTypesViolation[] = [];

/** Read by the diagnostics panel and by QA. Contains sink names only, never the rejected string. */
export function getTrustedTypesViolations(): readonly TrustedTypesViolation[] {
  return violations;
}

export function installTrustedTypesPolicy(monotonicNow: () => number): void {
  const tt = (window as unknown as { trustedTypes?: TrustedTypePolicyFactory }).trustedTypes;
  if (tt === undefined) {
    // Firefox and Safari lag here. The CSP directive is simply inert in those browsers, so
    // Trusted Types is a Chromium-only control for now and must be reported that way rather than
    // claimed as cross-browser coverage. The ESLint sink bans apply everywhere and are what
    // actually keeps the sinks out of the source.
    return;
  }

  const refuse = (sink: TrustedTypesViolation['sink']) => (): never => {
    violations.push({ sink, atMs: monotonicNow() });
    throw new Error(
      `MV_TRUSTED_TYPES_REFUSED: the default Trusted Types policy rejects all input at ${sink}. ` +
        'Method Vault has no legitimate HTML, script or script-URL sink. If you believe you need ' +
        'one, it requires an ADR and a named policy — not a change to the default policy.',
    );
  };

  try {
    tt.createPolicy('default', {
      createHTML: refuse('createHTML'),
      createScript: refuse('createScript'),
      createScriptURL: refuse('createScriptURL'),
    });
  } catch {
    // Creating `default` twice throws. If we lost the race, something else claimed it first —
    // which is itself worth knowing about.
    violations.push({ sink: 'createHTML', atMs: monotonicNow() });
  }
}
