/**
 * Network recorder — the `page.route('**\/*')` half of the leak scan.
 *
 * Two assertions, both from plan §354 and Slice 1 acceptance criterion 7:
 *
 *   1. No canary variant appears in any request's METHOD, URL, HEADER name or
 *      value, or BODY.
 *   2. Every request's host is in a one-entry allowlist. This is the assertion
 *      that catches the leak nobody predicts — a telemetry SDK, a font CDN, a
 *      source-map upload, an error reporter. Those do not need to carry the
 *      canary to be a finding; a security product that talks to a host nobody
 *      declared has already failed.
 *
 * Route interception is attached at the BROWSER CONTEXT level, not the page,
 * so requests from popups, iframes and any page opened later in the same
 * context are covered. Attaching to a single page is the standard way to end up
 * with a clean report that only watched one tab.
 *
 * ---------------------------------------------------------------------------
 * WHAT THIS DOES NOT SEE — carry these into the report, not into a footnote.
 *
 *   * Service worker traffic when the worker was registered before the route
 *     handler attached. Slice 1 forbids service workers entirely (AC27), and
 *     `assertNoServiceWorker()` below enforces that, which is also what makes
 *     this limitation moot.
 *   * WebSocket frame payloads are captured via a separate listener; `route`
 *     sees the handshake only.
 *   * Streaming response bodies (SSE). The request is seen; the stream is not.
 *   * Anything sent before the recorder attached. Attach before the first
 *     navigation.
 *   * `navigator.sendBeacon` during page teardown may not surface at all.
 */

import type { BrowserContext, Page, Request, Route } from '@playwright/test';
import { findCanaries, type Canary, type Match } from './canary.ts';
import type { LeakReport } from './report.ts';

export const SOURCE_REQUESTS = 'network.requests';
export const SOURCE_HOSTS = 'network.hosts';
export const SOURCE_RESPONSES = 'network.responses';
export const SOURCE_WEBSOCKETS = 'network.websockets';

export interface NetworkRecorderOptions {
  readonly canaries: readonly Canary[];
  readonly report: LeakReport;
  /**
   * Allowed request hosts. The plan calls for a ONE-ENTRY allowlist; the API
   * accepts an array so the two-origin E2E fixture can declare the staff and
   * portal origins, and the recorder warns loudly above two entries.
   *
   * Include the port when the origin uses a non-default one; comparison is on
   * `URL.host`.
   */
  readonly allowedHosts: readonly string[];
  /** Scan response bodies too. Default true. */
  readonly scanResponses?: boolean;
  /** Schemes exempt from the host allowlist. Default: data:, blob:, about:. */
  readonly exemptSchemes?: readonly string[];
}

export interface HostViolation {
  readonly host: string;
  readonly url: string;
  readonly method: string;
  readonly resourceType: string;
  readonly initiator: string;
}

export interface NetworkRecorder {
  /** Requests observed. */
  readonly requestCount: number;
  /** Hosts contacted, for the report. */
  hosts(): string[];
  /** Requests to hosts outside the allowlist. */
  hostViolations(): HostViolation[];
  /** Canary hits across every observed request. */
  matches(): Match[];
  /** Write everything into the report. Call before asserting. */
  finalise(): void;
  /** Detach the route handler. */
  dispose(): Promise<void>;
}

const DEFAULT_EXEMPT_SCHEMES = ['data:', 'blob:', 'about:', 'chrome-extension:'];

export async function attachNetworkRecorder(
  target: Page | BrowserContext,
  options: NetworkRecorderOptions,
): Promise<NetworkRecorder> {
  const {
    canaries,
    report,
    allowedHosts,
    scanResponses = true,
    exemptSchemes = DEFAULT_EXEMPT_SCHEMES,
  } = options;

  report.register(SOURCE_REQUESTS);
  report.register(SOURCE_HOSTS);
  if (scanResponses) report.register(SOURCE_RESPONSES);
  report.register(SOURCE_WEBSOCKETS);

  if (allowedHosts.length === 0) {
    throw new Error(
      'attachNetworkRecorder: allowedHosts is empty. An empty allowlist would fail every ' +
        'request and teach whoever debugs it to delete the check. Declare the origins.',
    );
  }
  if (allowedHosts.length > 2) {
    console.warn(
      `[leak-scan] allowedHosts has ${allowedHosts.length} entries. The plan specifies a ` +
        'one-entry allowlist (two for the staff+portal origin pair). Every extra entry is a ' +
        'destination a secret is permitted to reach.',
    );
  }

  const allowed = new Set(allowedHosts.map((h) => h.toLowerCase()));
  const context: BrowserContext =
    'context' in target && typeof (target as Page).context === 'function'
      ? (target as Page).context()
      : (target as BrowserContext);

  const seenHosts = new Set<string>();
  const violations: HostViolation[] = [];
  const matches: Match[] = [];
  const responseMatches: Match[] = [];
  const websocketMatches: Match[] = [];
  let requestCount = 0;
  let responseCount = 0;
  let websocketFrames = 0;
  let responseFailures = 0;

  const scan = (label: string, haystack: string | null | undefined, sink: Match[]): void => {
    if (!haystack) return;
    for (const hit of findCanaries(haystack, canaries)) {
      sink.push({ ...hit, canary: `${hit.canary} (${label})` });
    }
  };

  const handler = async (route: Route, request: Request): Promise<void> => {
    requestCount += 1;
    const url = request.url();

    // ---- host allowlist -------------------------------------------------
    let host = '';
    const scheme = url.slice(0, url.indexOf(':') + 1);
    if (!exemptSchemes.includes(scheme)) {
      try {
        host = new URL(url).host.toLowerCase();
        seenHosts.add(host);
        if (!allowed.has(host)) {
          violations.push({
            host,
            url: redactUrl(url),
            method: request.method(),
            resourceType: request.resourceType(),
            initiator: request.frame()?.url() ?? '(unknown frame)',
          });
        }
      } catch {
        violations.push({
          host: '(unparseable)',
          url: redactUrl(url),
          method: request.method(),
          resourceType: request.resourceType(),
          initiator: '(unknown)',
        });
      }
    }

    // ---- canary search: method, url, headers, body ----------------------
    scan('method', request.method(), matches);
    scan('url', url, matches);

    try {
      const headers = await request.allHeaders();
      for (const [name, value] of Object.entries(headers)) {
        scan(`header-name:${name}`, name, matches);
        scan(`header:${name}`, value, matches);
      }
    } catch {
      // allHeaders() can reject on a request that was already handled.
      scan('headers(sync)', JSON.stringify(request.headers()), matches);
    }

    scan('body', request.postData(), matches);
    const buffer = request.postDataBuffer();
    if (buffer) {
      // Binary bodies: scan both the utf8 and latin1 interpretations. A canary
      // inside a protobuf/CBOR/multipart frame will not survive a strict utf8
      // decode, and latin1 is byte-preserving.
      scan('body(binary-utf8)', buffer.toString('utf8'), matches);
      scan('body(binary-latin1)', buffer.toString('latin1'), matches);
      scan('body(binary-hex)', buffer.toString('hex'), matches);
    }

    await route.continue();
  };

  await context.route('**/*', handler);

  if (scanResponses) {
    context.on('response', (response) => {
      responseCount += 1;
      void response
        .body()
        .then((body) => {
          scan(`response:${redactUrl(response.url())}`, body.toString('utf8'), responseMatches);
        })
        .catch(() => {
          // Redirects, 204s and aborted requests have no body. Only count a
          // failure when the response claimed to have one.
          responseFailures += 1;
        });
    });
  }

  context.on('page', (page) => {
    page.on('websocket', (ws) => {
      scan('websocket-url', ws.url(), websocketMatches);
      ws.on('framesent', (frame) => {
        websocketFrames += 1;
        scan('ws-sent', frame.payload.toString(), websocketMatches);
      });
      ws.on('framereceived', (frame) => {
        websocketFrames += 1;
        scan('ws-received', frame.payload.toString(), websocketMatches);
      });
    });
  });

  return {
    get requestCount() {
      return requestCount;
    },
    hosts: () => [...seenHosts].sort(),
    hostViolations: () => violations,
    matches: () => [...matches, ...responseMatches, ...websocketMatches],
    finalise() {
      report.recordScan(SOURCE_REQUESTS, {
        coverage: `${requestCount} requests (method, URL, headers, body)`,
        unitsScanned: requestCount,
        hits: matches,
      });

      if (requestCount === 0) {
        report.recordUnverifiable(
          SOURCE_REQUESTS,
          'zero requests were intercepted. Either the recorder attached after the traffic, ' +
            'or the test never exercised the network. Zero requests is not a clean scan.',
        );
      }

      // Host allowlist violations are recorded as hits so they fail the same
      // assertion. A request to an undeclared host is a finding whether or not
      // it carried the canary.
      report.recordScan(SOURCE_HOSTS, {
        coverage: `${seenHosts.size} host(s) contacted; allowlist = [${[...allowed].join(', ')}]`,
        unitsScanned: seenHosts.size,
        hits: violations.map((v) => ({
          canary: `host-allowlist:${v.host}`,
          encoding: 'raw' as const,
          offset: 0,
          context: `${v.method} ${v.url} (${v.resourceType}) from ${v.initiator}`,
        })),
      });

      if (scanResponses) {
        report.recordScan(SOURCE_RESPONSES, {
          coverage: `${responseCount} responses (${responseFailures} bodies unreadable)`,
          unitsScanned: responseCount,
          hits: responseMatches,
        });
      }

      report.recordScan(SOURCE_WEBSOCKETS, {
        coverage:
          websocketFrames === 0
            ? 'no websocket frames observed'
            : `${websocketFrames} frames (sent and received)`,
        unitsScanned: websocketFrames,
        hits: websocketMatches,
      });
    },
    async dispose() {
      await context.unroute('**/*', handler);
    },
  };
}

/**
 * Slice 1 acceptance criterion 27 requires that no service worker is
 * registered. That is a security requirement in its own right — a service
 * worker is a persistent, same-origin request interceptor that outlives the
 * page — and it is also what keeps this recorder's coverage honest, because
 * traffic a worker originates can bypass route interception.
 */
export async function assertNoServiceWorker(page: Page): Promise<void> {
  const registrations = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return { supported: false, count: 0, scopes: [] as string[] };
    const regs = await navigator.serviceWorker.getRegistrations();
    return { supported: true, count: regs.length, scopes: regs.map((r) => r.scope) };
  });

  if (registrations.count > 0) {
    throw new Error(
      `A service worker is registered (${registrations.scopes.join(', ')}). Slice 1 forbids ` +
        'service workers (AC27): a worker is a persistent same-origin request interceptor, ' +
        'and its traffic can bypass the leak-scan network recorder.',
    );
  }
}

/** Strip query and fragment before a URL enters a report. */
function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}${parsed.search ? '?<redacted>' : ''}`;
  } catch {
    return '<unparseable url>';
  }
}
