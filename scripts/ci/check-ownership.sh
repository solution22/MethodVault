#!/usr/bin/env bash
#
# check-ownership.sh — fail a PR whose changed files fall outside the allowed
# paths for its branch prefix.
#
# Source of truth: docs/11-integrated-plan.md §11 (worktree, branch and agent
# ownership plan) and .github/CODEOWNERS, which is derived from it.
#
# Why this exists: four agents work in parallel worktrees on one repository.
# CODEOWNERS controls *review*; it does not stop a branch writing a file it does
# not own, and a silent cross-role edit is how two agents clobber each other and
# how an unreviewed change lands in a security-owned path. This check is the
# write-side counterpart.
#
# Branch prefixes (plan §368 — "one long-lived branch per role"):
#   sec/*   Security and Cryptography Architect
#   be/*    Backend and Data Architect
#   fe/*    Frontend and UX Architect
#   qa/*    QA, DevSecOps and Test Architect
#   lead/*  Lead Architect / integrator — unrestricted (owns root configs,
#           the lockfile, ADRs and every batched integration change)
#
# Any other prefix fails. That is deliberate: an unrecognised branch has no
# declared ownership, and defaulting to "allow" would make the whole check
# bypassable by naming a branch `feature/x`.
#
# Additional rule (plan §393): packages/contracts is the only three-way-owned
# path and the only realistic collision point. It may be changed only in PRs
# that touch nothing else.
#
# Usage:
#   scripts/ci/check-ownership.sh                 # infer branch + base from CI env
#   scripts/ci/check-ownership.sh --branch qa/ci --base main
#   scripts/ci/check-ownership.sh --files-from changed.txt --branch qa/ci
#   scripts/ci/check-ownership.sh --list          # print the ownership map
#
# Requires a full-history checkout (actions/checkout with fetch-depth: 0) so the
# merge base is reachable.

set -euo pipefail

BRANCH=""
BASE=""
FILES_FROM=""
LIST_ONLY=0

while [ $# -gt 0 ]; do
  case "$1" in
    --branch)     BRANCH="${2:-}"; shift 2 ;;
    --base)       BASE="${2:-}"; shift 2 ;;
    --files-from) FILES_FROM="${2:-}"; shift 2 ;;
    --list)       LIST_ONLY=1; shift ;;
    -h|--help)    sed -n '2,45p' "$0"; exit 0 ;;
    *) echo "check-ownership: unknown argument '$1'" >&2; exit 2 ;;
  esac
done

# --------------------------------------------------------------------------
# The ownership map.
#
# Patterns are shell `case` patterns. Note that in `case`, `*` matches `/` too,
# so `packages/crypto/*` is equivalent to the glob `packages/crypto/**`.
# Each block lists exactly the paths that role may WRITE.
# --------------------------------------------------------------------------

allowed_for_role() {
  role="$1"
  file="$2"

  # Paths every role may write: nothing. Root configs, docs and ADRs are the
  # Lead's, per CODEOWNERS `*  @lead`. Raise it here only with a plan amendment.

  case "$role" in
    sec)
      case "$file" in
        packages/crypto/*)                    return 0 ;;
        packages/policy/*)                    return 0 ;;
        packages/contracts/*)                 return 0 ;;
        packages/db/migrations/*)             return 0 ;;
        packages/db/src/classification.ts)    return 0 ;;
        apps/api/src/authz/*)                 return 0 ;;
        apps/api/src/audit/*)                 return 0 ;;
        apps/method-web/src/crypto-adapter/*) return 0 ;;
        apps/method-web/src/secret-*/*)       return 0 ;;
        apps/portal/*)                        return 0 ;;
        tests/abuse/*)                        return 0 ;;
      esac
      ;;
    be)
      case "$file" in
        packages/policy/*)                    return 0 ;;
        packages/contracts/*)                 return 0 ;;
        packages/db/*)                        return 0 ;;
        apps/api/*)                           return 0 ;;
        tests/authz-matrix/*)                 return 0 ;;
      esac
      ;;
    fe)
      case "$file" in
        packages/contracts/*)                 return 0 ;;
        apps/method-web/*)                    return 0 ;;
        apps/portal/*)                        return 0 ;;
      esac
      ;;
    qa)
      case "$file" in
        tests/*)                              return 0 ;;
        scripts/ci/*)                         return 0 ;;
        .github/workflows/*)                  return 0 ;;
      esac
      ;;
    lead)
      return 0
      ;;
  esac
  return 1
}

print_map() {
  cat <<'MAP'
Branch prefix -> writable paths (docs/11-integrated-plan.md §11)

sec/*   packages/crypto/**
        packages/policy/**
        packages/contracts/**              (contracts-only PRs — see isolation rule)
        packages/db/migrations/**
        packages/db/src/classification.ts
        apps/api/src/authz/**
        apps/api/src/audit/**
        apps/method-web/src/crypto-adapter/**
        apps/method-web/src/secret-*/**
        apps/portal/**
        tests/abuse/**

be/*    packages/policy/**
        packages/contracts/**              (contracts-only PRs)
        packages/db/**
        apps/api/**
        tests/authz-matrix/**

fe/*    packages/contracts/**              (contracts-only PRs)
        apps/method-web/**
        apps/portal/**

qa/*    tests/**
        scripts/ci/**
        .github/workflows/**

lead/*  everything, including /package.json, /package-lock.json,
        /tsconfig*.json, /.nvmrc, /docs/**, /.github/CODEOWNERS

Isolation rule: if any changed file is under packages/contracts/, then EVERY
changed file must be under packages/contracts/ (plan §393).
MAP
}

if [ "$LIST_ONLY" = "1" ]; then
  print_map
  exit 0
fi

# --------------------------------------------------------------------------
# Resolve branch
# --------------------------------------------------------------------------
if [ -z "$BRANCH" ]; then
  BRANCH="${GITHUB_HEAD_REF:-}"
fi
if [ -z "$BRANCH" ]; then
  BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo '')"
fi
if [ -z "$BRANCH" ] || [ "$BRANCH" = "HEAD" ]; then
  echo "check-ownership: FAIL — cannot determine the branch name." >&2
  echo "  Pass --branch, or run in a PR context where GITHUB_HEAD_REF is set." >&2
  exit 2
fi

ROLE="${BRANCH%%/*}"
case "$ROLE" in
  sec|be|fe|qa|lead) ;;
  *)
    echo "check-ownership: FAIL — branch '$BRANCH' has no recognised role prefix." >&2
    echo >&2
    echo "  Branches must be named <role>/<topic> with role in: sec, be, fe, qa, lead." >&2
    echo "  An unrecognised prefix has no declared ownership, so this check cannot" >&2
    echo "  decide what the branch may write, and defaulting to allow would make the" >&2
    echo "  whole gate bypassable. Rename the branch." >&2
    echo >&2
    print_map >&2
    exit 1
    ;;
esac

# --------------------------------------------------------------------------
# Resolve the changed file list
# --------------------------------------------------------------------------
if [ -n "$FILES_FROM" ]; then
  if [ ! -f "$FILES_FROM" ]; then
    echo "check-ownership: FAIL — --files-from '$FILES_FROM' does not exist." >&2
    exit 2
  fi
  CHANGED="$(cat "$FILES_FROM")"
else
  if [ -z "$BASE" ]; then
    BASE="${GITHUB_BASE_REF:-main}"
  fi
  BASE_REF="$BASE"
  if git rev-parse --verify --quiet "origin/$BASE" >/dev/null; then
    BASE_REF="origin/$BASE"
  elif ! git rev-parse --verify --quiet "$BASE" >/dev/null; then
    echo "check-ownership: FAIL — base ref '$BASE' is not reachable." >&2
    echo "  Checkout with fetch-depth: 0 so the merge base exists." >&2
    exit 2
  fi
  MERGE_BASE="$(git merge-base "$BASE_REF" HEAD)"
  CHANGED="$(git diff --name-only "$MERGE_BASE" HEAD)"
fi

# Empty diff is not a pass. A PR that changes nothing is a mistake, and a
# silently-empty file list would make this gate report success for any breakage
# in how the diff is computed.
if [ -z "${CHANGED//[[:space:]]/}" ]; then
  echo "check-ownership: FAIL — no changed files were detected." >&2
  echo "  Either this PR is empty, or the diff computation is wrong (shallow" >&2
  echo "  checkout, wrong base ref). Both are failures, not passes." >&2
  exit 1
fi

# --------------------------------------------------------------------------
# Evaluate
# --------------------------------------------------------------------------
VIOLATIONS=""
CONTRACTS_TOUCHED=0
NON_CONTRACTS_TOUCHED=0
COUNT=0

while IFS= read -r file; do
  [ -n "$file" ] || continue
  COUNT=$((COUNT + 1))

  case "$file" in
    packages/contracts/*) CONTRACTS_TOUCHED=1 ;;
    *)                    NON_CONTRACTS_TOUCHED=1 ;;
  esac

  if ! allowed_for_role "$ROLE" "$file"; then
    VIOLATIONS="${VIOLATIONS}${file}"$'\n'
  fi
done <<EOF
$CHANGED
EOF

echo "check-ownership: branch '$BRANCH' (role '$ROLE'), $COUNT changed file(s)."

STATUS=0

if [ -n "$VIOLATIONS" ]; then
  STATUS=1
  echo >&2
  echo "check-ownership: FAIL — files outside the '$ROLE' ownership set:" >&2
  printf '  %s\n' $VIOLATIONS >&2
  echo >&2
  echo "  Move these into a lead/* integration PR, or have the owning role make" >&2
  echo "  the change on its own branch. Do not widen the map without amending" >&2
  echo "  docs/11-integrated-plan.md §11 and .github/CODEOWNERS in the same PR." >&2
fi

if [ "$CONTRACTS_TOUCHED" = "1" ] && [ "$NON_CONTRACTS_TOUCHED" = "1" ] && [ "$ROLE" != "lead" ]; then
  STATUS=1
  echo >&2
  echo "check-ownership: FAIL — contracts isolation rule (plan §393)." >&2
  echo "  packages/contracts is owned three ways (@backend @frontend @security)" >&2
  echo "  and is the only realistic collision point in the repository. A PR that" >&2
  echo "  touches it must touch nothing else, so that the three-way review is" >&2
  echo "  about the contract and only the contract." >&2
fi

if [ "$STATUS" = "0" ]; then
  echo "check-ownership: PASS — all changed files are within the '$ROLE' ownership set."
else
  echo >&2
  print_map >&2
fi

exit "$STATUS"
