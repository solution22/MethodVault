/**
 * The `Secret` boundary type.
 *
 * Plan R13 strengthened docs/07's "clear secret material from UI state on lock" to
 * **"secret material must never enter UI state"** — stronger, and mechanically testable. This
 * type is the mechanism.
 *
 * WHAT IT ACTUALLY GUARANTEES
 *   - It cannot be JSON-serialised, string-interpolated, coerced, logged or structured-cloned
 *     without throwing. Every accidental exfiltration route out of the UI layer goes through one
 *     of those five operations, so every one of them fails loudly instead of silently succeeding.
 *   - It is nominal (a #private field), so TypeScript will not let a `string` be passed where a
 *     `Secret` is expected, nor a `Secret` where a `string` is expected. That is what stops one
 *     reaching a route param, a query key or a query cache entry, and it is enforced a second
 *     time by the import allowlist in eslint.config.js.
 *
 * WHAT IT DOES NOT GUARANTEE — say this out loud in every report
 *   - It is not memory protection. Plan §4: "memory zeroisation in JS [is not enforceable] —
 *     strings are immutable and GC-copied … a value that ever becomes a string cannot be erased."
 *     Real key material lives in Uint8Array/WASM inside the crypto worker and is sodium_memzero'd
 *     there. This type holds bytes so that `wipe()` means something, but the moment
 *     `withPlaintext()` builds a string for rendering, that string is beyond our control until
 *     the GC decides otherwise.
 *   - It is not an XSS boundary. Attacker JS on this origin can call `withPlaintext()`. Plan §8:
 *     the worker "removes accidental exposure, not deliberate attack. Shortening the unlocked
 *     window is the only real control."
 */

const NEVER_SERIALISE =
  'Secret cannot be serialised, coerced or cloned. This is a security boundary, not a bug. ' +
  'If you need the value, call withPlaintext(secret, fn) inside the smallest possible scope.';

/** Thrown by every hostile hook. Carries no value, no length and no partial content. */
export class SecretBoundaryViolation extends Error {
  readonly code = 'SECRET_BOUNDARY_VIOLATION' as const;
  constructor(operation: string) {
    super(`${NEVER_SERIALISE} (attempted: ${operation})`);
    this.name = 'SecretBoundaryViolation';
  }
}

export class Secret {
  /**
   * Private class field. Not an own enumerable property, therefore invisible to
   * Object.keys, spread, JSON.stringify's default walk and structuredClone.
   */
  #bytes: Uint8Array | null;
  #label: string;

  private constructor(bytes: Uint8Array, label: string) {
    this.#bytes = bytes;
    this.#label = label;

    /*
     * structuredClone() copies own enumerable properties and, for a plain class instance,
     * happily produces `{}` — it would NOT throw, and a silent empty object is worse than a
     * throw because the caller believes the clone worked. A function-valued own property makes
     * the structured-clone algorithm raise DataCloneError, which is the behaviour we want and
     * which Slice 1 criterion-style tests can assert. It is enumerable so the algorithm reaches
     * it; JSON.stringify never sees it because toJSON throws first.
     */
    Object.defineProperty(this, '__mvUncloneable', {
      value: function mvSecretIsNotCloneable(): never {
        throw new SecretBoundaryViolation('structuredClone');
      },
      enumerable: true,
      writable: false,
      configurable: false,
    });
    Object.seal(this);
  }

  /** Create from UTF-8 bytes. This is the path @mv/crypto should use. */
  static fromBytes(bytes: Uint8Array, label: string): Secret {
    return new Secret(bytes.slice(), label);
  }

  /**
   * Create from a string.
   *
   * ONLY for static fixtures and for reading an uncontrolled <input> at submit time, where a
   * string already exists and refusing to accept one would not un-create it. Every use is a
   * value that cannot be erased; keep the count of call sites small and reviewable.
   */
  static unsafeFromString(value: string, label: string): Secret {
    return new Secret(new TextEncoder().encode(value), label);
  }

  /** A non-secret human label ("Password", "TOTP seed") for announcements and aria text. */
  get label(): string {
    return this.#label;
  }

  /** Character count for "Password shown on screen, N characters". Never the content. */
  get length(): number {
    if (this.#bytes === null) return 0;
    // Byte length, not code-point count. For an ASCII password these are equal; for anything
    // else the announcement would be wrong, so decode for the count and accept the transient
    // string. Wave 2 should move this into the worker.
    return [...new TextDecoder().decode(this.#bytes)].length;
  }

  get isWiped(): boolean {
    return this.#bytes === null;
  }

  /**
   * The ONLY read path.
   *
   * Scope the callback as tightly as possible and never let the value escape it — returning the
   * plaintext from `fn` defeats the entire type. Reviewers: any `withPlaintext(s, v => v)` is a
   * defect.
   */
  withPlaintext<T>(fn: (plaintext: string) => T): T {
    if (this.#bytes === null) throw new SecretBoundaryViolation('read after wipe');
    return fn(new TextDecoder().decode(this.#bytes));
  }

  /** Byte-level read, for handing material to the crypto worker without ever forming a string. */
  withBytes<T>(fn: (bytes: Uint8Array) => T): T {
    if (this.#bytes === null) throw new SecretBoundaryViolation('read after wipe');
    return fn(this.#bytes);
  }

  /**
   * Overwrite the backing buffer and drop the reference.
   *
   * Honest limits: this erases the Uint8Array we hold. It does not erase any string produced by
   * withPlaintext(), any copy the JIT made, any DOM text node still mounted, or the OS clipboard.
   */
  wipe(): void {
    if (this.#bytes !== null) {
      this.#bytes.fill(0);
      this.#bytes = null;
    }
  }

  /* ---------------------------------------------------------------------------------------
   * Hostile hooks. Each one closes a real exfiltration route.
   * ------------------------------------------------------------------------------------ */

  /** JSON.stringify, and therefore fetch bodies, query cache dehydration, logs, error reports. */
  toJSON(): never {
    throw new SecretBoundaryViolation('JSON.stringify');
  }

  /** `${secret}`, secret + '', String(secret), +secret, alert(secret). */
  [Symbol.toPrimitive](): never {
    throw new SecretBoundaryViolation('type coercion');
  }

  override toString(): never {
    throw new SecretBoundaryViolation('toString');
  }

  /** Object.prototype.valueOf, reached by relational operators and arithmetic. */
  valueOf(): never {
    throw new SecretBoundaryViolation('valueOf');
  }

  /** util.inspect in Node (Vitest output, SSR-era logging). */
  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return '[Secret redacted]';
  }

  get [Symbol.toStringTag](): string {
    return 'Secret';
  }
}

/** Convenience wrapper so call sites read as a scope, not as an accessor. */
export function withPlaintext<T>(secret: Secret, fn: (plaintext: string) => T): T {
  return secret.withPlaintext(fn);
}

/**
 * Compile-time assertion helper.
 *
 * `NoSecret<T>` resolves to `never` if T contains a Secret anywhere reachable. Apply it to
 * anything crossing into router state, a query cache, a store or postMessage:
 *
 *     function setSearch<T>(next: NoSecret<T>): void
 *
 * This is belt-and-braces on top of the ESLint import ban; the ban is the primary control
 * because it cannot be defeated by a structural type that happens to line up.
 */
export type NoSecret<T> = T extends Secret
  ? never
  : T extends readonly (infer U)[]
    ? readonly NoSecret<U>[]
    : T extends object
      ? { [K in keyof T]: NoSecret<T[K]> }
      : T;
