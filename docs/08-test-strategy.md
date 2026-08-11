# Test Strategy

Status: Mandatory baseline

## Definition of done

A slice is done only when acceptance criteria are met, required automated tests pass, security/QA review is complete, findings are resolved or explicitly accepted and documentation/contracts are current.

## Test layers

- Static type checking and linting
- Unit tests
- Component tests
- Cryptographic known-answer and property tests
- API/contract tests
- Database/tenant-isolation tests
- Integration tests
- End-to-end browser tests
- Accessibility tests
- Dependency/secret/static scanning
- Backup, recovery and incident exercises
- Independent penetration testing before production

## Mandatory authorisation matrix tests

- Cross-client and cross-vault isolation
- Group inheritance
- Direct versus inherited grants
- Deny precedence if implemented
- Expired/temporary access
- Suspended users
- Removed group members
- Use-only versus reveal
- Export/share default denial
- High-risk approval
- Two-person approval
- Client Owner limited to their organisation

## Mandatory cryptographic tests

- Encrypt/decrypt round trip
- Known-answer vectors where available
- Randomness and unique nonce behaviour
- Tampered authentication tag rejection
- Modified associated data rejection
- Malformed/truncated envelope rejection
- Unsupported algorithm/version rejection
- Key-version migration
- Wrong-recipient/wrong-vault failure
- Rotation and rewrapping
- Multi-device enrolment
- Recovery and failed recovery
- No plaintext in server payloads, logs or persistent browser storage

## CI gates

- Formatting/lint/type checks
- Unit/component tests
- API and migration checks
- Tenant-isolation integration tests
- E2E smoke tests
- Dependency and secret scanning
- Build reproducibility
- Required independent review for security-owned paths

No test may use real credentials.

