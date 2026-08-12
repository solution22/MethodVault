/**
 * The leak-scan report.
 *
 * Design rule that drives everything here: **a source that was not scanned is
 * not a clean source.** Every scanner registers its source before it runs, so
 * an exception, an unsupported browser API or a missing binary produces an
 * UNVERIFIABLE row that fails the assertion, rather than a source that quietly
 * vanishes from the report and leaves a shorter list of green ticks.
 *
 * Slice 1 acceptance criterion 7 requires the report to state hit counts per
 * source and to state the canary framing. Both are enforced structurally:
 * `toMarkdown()` always emits one row per registered source, and the framing
 * paragraph is appended by the renderer, not by the caller remembering to.
 */

import type { Match } from './canary.ts';

export type SourceStatus = 'unscanned' | 'scanned' | 'unverifiable' | 'deferred';

export interface SourceResult {
  readonly name: string;
  status: SourceStatus;
  /** Free text describing what was actually covered, e.g. "412 requests". */
  coverage: string;
  /** Bytes or items examined, for the report. */
  unitsScanned: number;
  hits: Match[];
  /** Why the source is unverifiable or deferred. Required for those states. */
  reason?: string;
}

export interface AssertOptions {
  /**
   * Permit `deferred` sources. Default false. A deferred source is a written
   * decision not to look somewhere; making it opt-in per assertion keeps that
   * decision at the call site where a reviewer will see it.
   */
  readonly allowDeferred?: boolean;
}

export const CANARY_FRAMING = [
  'CANARY STRATEGY — NOT A PROOF OF ABSENCE.',
  '',
  'This report shows that specific high-entropy tokens, in a specific set of',
  'encodings, were absent from a specific set of places at a specific moment. It',
  'does not show that no secret leaked. In particular it cannot see:',
  '',
  '  * plaintext that was never planted as a canary;',
  '  * a secret rendered as pixels in a screenshot or video frame;',
  '  * a secret inside a compressed or re-encrypted payload we did not decode;',
  '  * a secret that left by a channel this run did not exercise;',
  '  * timing, size or ordering side channels, which carry information without',
  '    carrying the bytes.',
  '',
  'A green result raises the cost of an undetected leak. It is evidence, not a',
  'guarantee, and any report or slice claim citing it must say so in these terms.',
].join('\n');

export class LeakReport {
  private readonly sources = new Map<string, SourceResult>();
  private readonly canaryValues = new Set<string>();

  constructor(readonly title: string = 'Leak scan') {}

  /** Declare a source up-front. Unscanned sources fail `assertClean()`. */
  register(name: string): SourceResult {
    const existing = this.sources.get(name);
    if (existing) return existing;
    const created: SourceResult = {
      name,
      status: 'unscanned',
      coverage: '(never ran)',
      unitsScanned: 0,
      hits: [],
    };
    this.sources.set(name, created);
    return created;
  }

  /** Record that a source was scanned successfully. */
  recordScan(name: string, opts: { coverage: string; unitsScanned: number; hits?: Match[] }): void {
    const source = this.register(name);
    source.status = 'scanned';
    source.coverage = opts.coverage;
    source.unitsScanned = opts.unitsScanned;
    if (opts.hits?.length) source.hits.push(...opts.hits);
  }

  /** Append hits to an already-registered source (streaming scanners). */
  addHits(name: string, hits: readonly Match[]): void {
    if (hits.length === 0) return;
    this.register(name).hits.push(...hits);
  }

  /**
   * Record that a source could not be scanned. This FAILS the assertion. Use
   * it for an unsupported API, a missing binary, a thrown error — anything
   * that means we looked and could not see.
   */
  recordUnverifiable(name: string, reason: string): void {
    const source = this.register(name);
    source.status = 'unverifiable';
    source.reason = reason;
    source.coverage = 'NOT SCANNED';
  }

  /**
   * Record a deliberate, written decision not to scan a source in this run.
   * Does not fail the assertion when `allowDeferred` is set, and is always
   * printed under its own heading so it cannot pass as coverage.
   */
  defer(name: string, reason: string): void {
    const source = this.register(name);
    source.status = 'deferred';
    source.reason = reason;
    source.coverage = 'DEFERRED';
  }

  /** Register the canary values this run planted, for the artifact scanner. */
  trackCanaries(values: readonly string[]): void {
    for (const v of values) this.canaryValues.add(v);
  }

  get plantedCanaries(): string[] {
    return [...this.canaryValues];
  }

  get results(): SourceResult[] {
    return [...this.sources.values()];
  }

  get totalHits(): number {
    return this.results.reduce((n, s) => n + s.hits.length, 0);
  }

  /** Throws with the full report unless every source is scanned and clean. */
  assertClean(opts: AssertOptions = {}): void {
    const problems: string[] = [];

    for (const source of this.results) {
      if (source.hits.length > 0) {
        problems.push(`${source.name}: ${source.hits.length} canary hit(s)`);
      }
      if (source.status === 'unscanned') {
        problems.push(
          `${source.name}: registered but never scanned — a source that did not run is not a clean source`,
        );
      }
      if (source.status === 'unverifiable') {
        problems.push(`${source.name}: UNVERIFIABLE — ${source.reason ?? 'no reason recorded'}`);
      }
      if (source.status === 'deferred' && !opts.allowDeferred) {
        problems.push(
          `${source.name}: DEFERRED — ${source.reason ?? 'no reason recorded'} (pass { allowDeferred: true } to accept this in writing)`,
        );
      }
    }

    if (problems.length === 0) return;

    throw new Error(
      [`${this.title}: FAILED`, '', ...problems.map((p) => `  - ${p}`), '', this.toText()].join('\n'),
    );
  }

  toText(): string {
    const rows = this.results;
    const nameWidth = Math.max(6, ...rows.map((r) => r.name.length));
    const lines: string[] = [];

    lines.push(`${this.title}`);
    lines.push('='.repeat(this.title.length));
    lines.push('');
    lines.push(
      `${'source'.padEnd(nameWidth)}  ${'status'.padEnd(12)}  ${'hits'.padStart(5)}  coverage`,
    );
    lines.push('-'.repeat(nameWidth + 40));

    for (const r of rows) {
      lines.push(
        `${r.name.padEnd(nameWidth)}  ${r.status.padEnd(12)}  ${String(r.hits.length).padStart(5)}  ${r.coverage}`,
      );
    }

    lines.push('');
    lines.push(`total hits: ${this.totalHits}`);
    lines.push(`canaries planted: ${this.canaryValues.size}`);

    const withReasons = rows.filter((r) => r.reason);
    if (withReasons.length > 0) {
      lines.push('');
      lines.push('Sources not covered:');
      for (const r of withReasons) {
        lines.push(`  ${r.name} [${r.status}] — ${r.reason}`);
      }
    }

    const withHits = rows.filter((r) => r.hits.length > 0);
    if (withHits.length > 0) {
      lines.push('');
      lines.push('Hits (canary value redacted — a leak report must not restate the leak):');
      for (const r of withHits) {
        lines.push(`  ${r.name}:`);
        for (const hit of r.hits.slice(0, 20)) {
          lines.push(`    ${hit.canary} as ${hit.encoding} @${hit.offset}: ${hit.context}`);
        }
        if (r.hits.length > 20) lines.push(`    … and ${r.hits.length - 20} more`);
      }
    }

    lines.push('');
    lines.push(CANARY_FRAMING);
    return lines.join('\n');
  }

  toMarkdown(): string {
    const lines: string[] = [];
    lines.push(`### ${this.title}`);
    lines.push('');
    lines.push('| source | status | hits | coverage |');
    lines.push('|---|---|---:|---|');
    for (const r of this.results) {
      const icon =
        r.hits.length > 0 ? ':x:' : r.status === 'scanned' ? ':white_check_mark:' : ':warning:';
      lines.push(`| \`${r.name}\` | ${icon} ${r.status} | ${r.hits.length} | ${r.coverage} |`);
    }
    lines.push('');
    lines.push(`**Total hits: ${this.totalHits}**`);
    lines.push('');
    lines.push('> ' + CANARY_FRAMING.split('\n').join('\n> '));
    return lines.join('\n');
  }

  toJSON(): unknown {
    return {
      title: this.title,
      totalHits: this.totalHits,
      framing: CANARY_FRAMING,
      canaries: [...this.canaryValues],
      sources: this.results.map((r) => ({
        name: r.name,
        status: r.status,
        hits: r.hits.length,
        coverage: r.coverage,
        reason: r.reason ?? null,
        // Contexts only; never the matched value.
        samples: r.hits.slice(0, 20).map((h) => ({
          canary: h.canary,
          encoding: h.encoding,
          offset: h.offset,
          context: h.context,
        })),
      })),
    };
  }
}
