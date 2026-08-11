# Frontend Architecture

Status: Draft; framework choice follows repository inspection

## Experience areas

- Authentication and device enrolment
- Vault lock/unlock
- Method dashboard
- Vault and client directories
- Teams & Access
- Requests and approvals
- Individual vault and collections
- Add/edit credential
- Health, activity and security
- Client portal

## Security boundaries

Create a dedicated crypto module with a narrow typed interface. UI components must not implement algorithms directly. Sensitive state must be distinguishable from ordinary application state and cleared on lock/logout/session revocation.

Do not persist plaintext secrets in:

- localStorage;
- sessionStorage;
- IndexedDB unless an approved encrypted design explicitly requires it;
- query strings;
- route state;
- analytics events;
- error reports;
- service-worker caches.

## Component areas

- App shell and organisation context
- Vault lock state
- Search/filter primitives
- Vault/client cards and tables
- Collection navigation
- Credential row/detail panel
- Secret-field controls
- Permission preset/capability editor
- Effective-access explainer
- Access request review
- Client invitation/portal management
- Security health and audit timeline

## Accessibility

- WCAG 2.2 AA target
- Full keyboard operation
- Visible focus
- Semantic form controls and errors
- No colour-only security status
- Screen-reader announcements for reveal/copy/lock actions without exposing secret values
- Reduced motion support

## Frontend tests

- Unit tests for reducers, policy presentation and crypto adapters
- Component tests for secret fields and permission controls
- Contract tests against generated API types
- E2E tests for lock/unlock, create/retrieve, sharing, revocation and requests
- Accessibility automation plus manual keyboard/screen-reader review

