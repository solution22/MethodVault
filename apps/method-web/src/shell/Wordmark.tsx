/**
 * The two marks in mockup 1: "Method Vault" (shield + wordmark) at the top of the sidebar, and
 * the "method." / DIGITAL wordmark pinned bottom-left.
 *
 * Both are drawn as SVG/CSS rather than loaded as images. `img-src` permits only 'self' and
 * blob:, and there is no bundled logo asset yet; an SVG component also scales cleanly and
 * inherits currentColor for the collapsed rail.
 */
import type { ReactNode } from 'react';

export function ProductMark({ collapsed = false }: { collapsed?: boolean }): ReactNode {
  return (
    <span className="flex items-center gap-2.5">
      <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
        <path
          d="M16 4.5 26 8.4v7.9c0 5.9-4 10.3-10 11.7-6-1.4-10-5.8-10-11.7V8.4z"
          fill="none"
          stroke="var(--color-accent-text)"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <circle cx="16" cy="15" r="2.8" fill="var(--color-accent-text)" />
        <path d="M16 17.6v3.6" stroke="var(--color-accent-text)" strokeWidth="2" strokeLinecap="round" />
      </svg>
      {collapsed ? null : (
        <span className="text-[17px] font-semibold tracking-tight text-fg">Method Vault</span>
      )}
    </span>
  );
}

/**
 * Method Digital wordmark, pinned bottom-left (docs/12 §1).
 *
 * Marked aria-hidden and paired with a single sr-only sentence: a screen-reader user gains
 * nothing from "method full stop DIGITAL" as three separate text nodes.
 */
export function MethodDigitalWordmark({ collapsed = false }: { collapsed?: boolean }): ReactNode {
  if (collapsed) {
    return (
      <span className="flex justify-center py-1">
        <span aria-hidden="true" className="text-[15px] font-semibold tracking-tight text-fg-secondary">
          m<span className="text-accent-text">.</span>
        </span>
        <span className="mv-sr-only">Method Digital</span>
      </span>
    );
  }
  return (
    <span className="flex flex-col leading-none">
      <span aria-hidden="true" className="text-[19px] font-semibold tracking-tight text-fg-secondary">
        method<span className="text-accent-text">.</span>
      </span>
      <span aria-hidden="true" className="mt-1 text-[10px] font-medium tracking-[0.34em] text-fg-muted">
        DIGITAL
      </span>
      <span className="mv-sr-only">Method Digital</span>
    </span>
  );
}
