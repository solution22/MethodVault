/**
 * The live-region provider.
 *
 * One polite region and one assertive region, mounted once at the root and never unmounted. That
 * placement is not incidental: a live region must exist in the accessibility tree BEFORE its
 * content changes, or most screen readers miss the first announcement entirely. Creating a region
 * and writing to it in the same tick is the single most common reason "the announcement doesn't
 * fire".
 *
 * Announcements are drawn from the closed catalogue in ./messages.ts. There is no API here that
 * accepts arbitrary text, which is what makes Slice 1 criterion 29 ("no live-region string
 * contains any substring of the secret") a structural property rather than a review promise.
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { detectSecretLike } from '@/security/entropy-guard';
import { renderAnnouncement } from './messages';
import type { AnnouncementId, AnnouncementParams } from './messages';

export interface LiveRegionValue {
  announce<K extends AnnouncementId>(id: K, params: AnnouncementParams<K>): void;
}

const LiveRegionContext = createContext<LiveRegionValue | null>(null);

/**
 * Screen readers only re-announce when the text CHANGES. Announcing "Password hidden." twice in a
 * row would be silent the second time. A zero-width joiner appended on alternate announcements
 * makes consecutive identical messages differ as strings while sounding identical, which is the
 * least-bad of the available tricks (the alternative — clearing then re-setting across two
 * frames — races with React batching).
 */
const ZWJ = '⁠';

export function LiveRegionProvider({ children }: { children: ReactNode }): ReactNode {
  const [polite, setPolite] = useState('');
  const [assertive, setAssertive] = useState('');
  const toggleRef = useRef(false);

  const announce = useCallback(<K extends AnnouncementId>(id: K, params: AnnouncementParams<K>): void => {
    const { text, politeness } = renderAnnouncement(id, params);

    /*
     * Defence in depth. The catalogue already makes it impossible to pass a secret, but a
     * parameter of type FieldLabel is still a string, and a future catalogue entry could take
     * something richer. In dev, refuse to announce anything that looks like key material and say
     * so — without printing the offending value.
     */
    if (__MV_DEV__ && detectSecretLike(text) !== null) {
      throw new Error(
        `[mv/live-region] Announcement "${id}" produced high-entropy text. Live regions must never ` +
          'carry secret material (Slice 1 criterion 29). Value withheld.',
      );
    }

    toggleRef.current = !toggleRef.current;
    const decorated = toggleRef.current ? text : text + ZWJ;
    if (politeness === 'assertive') setAssertive(decorated);
    else setPolite(decorated);
  }, []);

  const value = useMemo<LiveRegionValue>(() => ({ announce }), [announce]);

  return (
    <LiveRegionContext value={value}>
      {children}
      {/*
        role + aria-live are both set. Redundant on paper, but the pairing is what actually works
        across NVDA/JAWS/VoiceOver in practice. aria-atomic ensures the whole sentence is read
        rather than only the changed words.
      */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="mv-sr-only"
        data-testid="mv-live-polite"
      >
        {polite}
      </div>
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className="mv-sr-only"
        data-testid="mv-live-assertive"
      >
        {assertive}
      </div>
    </LiveRegionContext>
  );
}

export function useAnnounce(): LiveRegionValue['announce'] {
  const value = useContext(LiveRegionContext);
  if (value === null) throw new Error('useAnnounce must be used inside <LiveRegionProvider>');
  return value.announce;
}
