/**
 * /wrong-origin and /portal/* — the portal boundary explainer.
 *
 * The client portal is a SEPARATE ORIGIN and a separate deployment (plan §8, amendment R5:
 * "Strike 'client portal web client OR portal route boundary'. It must be a separate origin —
 * cookies are host-scoped, paths are not a boundary.").
 *
 * So `/portal/*` does not exist in this application and must never be added to it. This route
 * exists to make that visible: a `/portal/...` URL typed or bookmarked against the staff origin
 * lands on an explanation rather than a 404, and — more usefully — rather than on someone
 * "fixing" it by adding portal routes here.
 *
 * The same screen serves requireOrgKind's rejection: a client-org session on the staff origin is
 * a wrong-origin problem, not a permissions problem.
 */
import type { ReactNode } from 'react';
import { Icon } from '@/components/ui/Icon';
import { ProductMark } from '@/shell/Wordmark';

export function WrongOriginScreen(): ReactNode {
  return (
    <main id="mv-main" className="grid min-h-full place-items-center bg-canvas px-6 py-12">
      <div className="w-full max-w-lg">
        <div className="mb-8 flex justify-center">
          <ProductMark />
        </div>

        <div className="mv-card p-6">
          <span className="mb-3 grid size-10 place-items-center rounded-[var(--radius-control)] bg-warning-bg text-warning-fg">
            <Icon name="alert-triangle" size={20} />
          </span>

          <h1 className="text-xl font-semibold text-fg">This is the Method staff application</h1>
          <p className="mt-2 text-body text-fg-secondary">
            Client access lives on a different address entirely — a separate site, with separate
            sign-in and separate cookies. It is not a section of this one, and it never will be.
          </p>

          <div className="mt-5 rounded-[var(--radius-control)] border border-hairline bg-canvas-sunken p-3">
            <p className="text-compact text-fg-secondary">
              If you are a client user, use the portal address in your invitation. If you work at
              Method Digital and reached this by mistake, go back to your vaults.
            </p>
          </div>

          <p className="mt-5 text-label text-fg-muted">
            Why two addresses: keeping them apart means a fault in one cannot reach the other&rsquo;s
            session, storage or decryption keys. It costs you a second sign-in if you use both. We
            think that is the right trade for a credential store.
          </p>
        </div>
      </div>
    </main>
  );
}
