#!/usr/bin/env bash
#
# check-release-approval.sh — assert that the human who approved this
# environment deployment is not the person who authored the change.
#
# Why the environment protection rule is not enough: GitHub environment
# reviewers gate the deployment, but a reviewer who is also the author can
# approve their own release unless "prevent self-review" is configured, and that
# setting is invisible from inside the workflow. A two-person rule that depends
# on a UI checkbox nobody can see from CI is not a control — it is a hope. This
# script reads the actual approval record and fails on self-approval, so the
# property is asserted at the moment it matters and is visible in the run log.
#
# It is the release-time counterpart of the same rule the product enforces on
# its own high-risk actions (plan §269: approvers must be distinct users and
# none may be the requester).
#
# Requires: gh CLI (present on GitHub-hosted runners), GH_TOKEN, and
# `permissions: actions: read, contents: read, pull-requests: read`.
#
# Usage: scripts/ci/check-release-approval.sh

set -euo pipefail

: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"
: "${GITHUB_RUN_ID:?GITHUB_RUN_ID is required}"
: "${GITHUB_SHA:?GITHUB_SHA is required}"
: "${GH_TOKEN:?GH_TOKEN is required}"

echo "check-release-approval: repository=$GITHUB_REPOSITORY run=$GITHUB_RUN_ID sha=$GITHUB_SHA"

# --------------------------------------------------------------------------
# Who approved this run's pending deployments?
# --------------------------------------------------------------------------
APPROVALS_JSON="$(gh api "repos/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}/approvals" 2>/dev/null || echo '[]')"

APPROVERS="$(printf '%s' "$APPROVALS_JSON" \
  | node -e '
      let raw = "";
      process.stdin.on("data", (c) => (raw += c));
      process.stdin.on("end", () => {
        let parsed;
        try { parsed = JSON.parse(raw); } catch { parsed = []; }
        const list = Array.isArray(parsed) ? parsed : [];
        const logins = list
          .filter((a) => (a.state || "").toLowerCase() === "approved")
          .map((a) => a.user && a.user.login)
          .filter(Boolean);
        process.stdout.write([...new Set(logins)].join("\n"));
      });
    ')"

if [ -z "${APPROVERS//[[:space:]]/}" ]; then
  cat >&2 <<EOF
check-release-approval: FAIL — no recorded approval for this run.

Either the environment has no required reviewers configured, or the approval
record could not be read. Both mean the two-person property is unverified, and
an unverified control fails.

Fix: configure required reviewers on the environment, and grant this job
'actions: read'.
EOF
  exit 1
fi

echo "Approver(s): $(printf '%s' "$APPROVERS" | tr '\n' ' ')"

# --------------------------------------------------------------------------
# Who authored the change? Three sources, all checked. A release must not be
# approved by the commit author, the commit committer, or the author of the PR
# that introduced the commit.
# --------------------------------------------------------------------------
COMMIT_JSON="$(gh api "repos/${GITHUB_REPOSITORY}/commits/${GITHUB_SHA}")"
COMMIT_AUTHOR="$(printf '%s' "$COMMIT_JSON" | node -e 'let r="";process.stdin.on("data",c=>r+=c).on("end",()=>{const j=JSON.parse(r);process.stdout.write((j.author&&j.author.login)||"")})')"
COMMIT_COMMITTER="$(printf '%s' "$COMMIT_JSON" | node -e 'let r="";process.stdin.on("data",c=>r+=c).on("end",()=>{const j=JSON.parse(r);process.stdout.write((j.committer&&j.committer.login)||"")})')"

PR_AUTHORS="$(gh api "repos/${GITHUB_REPOSITORY}/commits/${GITHUB_SHA}/pulls" \
  -H 'Accept: application/vnd.github+json' 2>/dev/null \
  | node -e 'let r="";process.stdin.on("data",c=>r+=c).on("end",()=>{let j=[];try{j=JSON.parse(r)}catch{};const l=(Array.isArray(j)?j:[]).map(p=>p.user&&p.user.login).filter(Boolean);process.stdout.write([...new Set(l)].join("\n"))})' || true)"

AUTHORS="$(printf '%s\n%s\n%s\n' "$COMMIT_AUTHOR" "$COMMIT_COMMITTER" "$PR_AUTHORS" \
  | grep -v '^$' | grep -v '^web-flow$' | sort -u || true)"

if [ -z "${AUTHORS//[[:space:]]/}" ]; then
  echo "check-release-approval: FAIL — could not determine the authorship of ${GITHUB_SHA}." >&2
  echo "  Without an author there is nothing to compare the approver against, so the" >&2
  echo "  separation-of-duties check cannot be made and must not be assumed." >&2
  exit 1
fi

echo "Author(s):   $(printf '%s' "$AUTHORS" | tr '\n' ' ')"

# --------------------------------------------------------------------------
# Compare
# --------------------------------------------------------------------------
SELF_APPROVED=""
while IFS= read -r approver; do
  [ -n "$approver" ] || continue
  while IFS= read -r author; do
    [ -n "$author" ] || continue
    if [ "$approver" = "$author" ]; then
      SELF_APPROVED="${SELF_APPROVED}${approver}"$'\n'
    fi
  done <<EOF
$AUTHORS
EOF
done <<EOF
$APPROVERS
EOF

DISTINCT_APPROVERS=0
while IFS= read -r approver; do
  [ -n "$approver" ] || continue
  found=0
  while IFS= read -r author; do
    [ -n "$author" ] || continue
    [ "$approver" = "$author" ] && found=1
  done <<EOF
$AUTHORS
EOF
  [ "$found" = "0" ] && DISTINCT_APPROVERS=$((DISTINCT_APPROVERS + 1))
done <<EOF
$APPROVERS
EOF

if [ -n "$SELF_APPROVED" ]; then
  echo >&2
  echo "check-release-approval: FAIL — self-approval detected:" >&2
  printf '  %s approved their own change\n' $SELF_APPROVED >&2
  echo >&2
  echo "  Deploy signing with two-person approval is a named control for the top" >&2
  echo "  risk in the register (malicious code delivery — plan §401). It only works" >&2
  echo "  if the second person is a different person." >&2
  exit 1
fi

if [ "$DISTINCT_APPROVERS" -lt 1 ]; then
  echo "check-release-approval: FAIL — no approver distinct from the change author." >&2
  exit 1
fi

echo "check-release-approval: PASS — ${DISTINCT_APPROVERS} approver(s) distinct from the change author."
