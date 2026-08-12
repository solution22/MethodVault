#!/usr/bin/env node
/**
 * check-licences.mjs — enforce scripts/ci/licence-allowlist.json against the
 * installed dependency tree.
 *
 * Input: the CycloneDX SBOM produced by the build+SBOM job, so the licence gate
 * grades exactly the same component list that ships and that we attest to at
 * release. Grading `npm ls` output separately would let the SBOM and the
 * licence decision drift apart, and the SBOM is the artefact auditors read.
 *
 * Usage:
 *   node scripts/ci/check-licences.mjs sbom.cdx.json
 *
 * Behaviour:
 *   - allowed            -> pass
 *   - allowedServerOnly  -> pass, unless the component is reachable from a
 *                           browser workspace, in which case FAIL
 *   - denied             -> FAIL
 *   - unknown/absent     -> FAIL (an unclassified licence is a legal unknown,
 *                           and unknowns block)
 *   - packageExceptions  -> pass with a printed justification
 *
 * Note on scope: CycloneDX from `@cyclonedx/cyclonedx-npm` records which
 * workspace a component was resolved for only when `--output-reproducible` and
 * dependency graph emission are on. Where the graph is absent this script
 * cannot prove browser-reachability and therefore treats allowedServerOnly as
 * FAIL rather than guessing. Failing closed on missing provenance is the point.
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const sbomPath = resolve(process.argv[2] ?? 'sbom.cdx.json');
const policyPath = resolve(new URL('./licence-allowlist.json', import.meta.url).pathname);

if (!existsSync(sbomPath)) {
  console.error(`check-licences: FAIL — no SBOM at ${sbomPath}.`);
  console.error('  Run the build+SBOM step first. A missing SBOM is not a pass.');
  process.exit(1);
}

const policy = JSON.parse(readFileSync(policyPath, 'utf8'));
const sbom = JSON.parse(readFileSync(sbomPath, 'utf8'));

const allowed = new Set(policy.allowed);
const serverOnly = new Set(policy.allowedServerOnly);
const denied = new Set(policy.denied);
const exceptions = policy.packageExceptions ?? {};

const components = Array.isArray(sbom.components) ? sbom.components : [];
if (components.length === 0) {
  console.error('check-licences: FAIL — the SBOM lists zero components.');
  console.error('  An empty SBOM grades 100% of nothing.');
  process.exit(1);
}

/** Extract every licence expression/id declared for a component. */
function licencesOf(component) {
  const out = [];
  for (const entry of component.licenses ?? []) {
    if (entry.license?.id) out.push(entry.license.id);
    else if (entry.license?.name) out.push(entry.license.name);
    else if (entry.expression) out.push(entry.expression);
  }
  return out;
}

/** Split an SPDX expression conservatively: every named licence must pass. */
function atomsOf(expression) {
  return expression
    .replace(/[()]/g, ' ')
    .split(/\s+(?:AND|OR|WITH)\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

const failures = [];
const warnings = [];
const exceptionsUsed = [];
let cleared = 0;

for (const component of components) {
  const name = component.name ?? '(unnamed)';
  const version = component.version ?? '?';
  const label = `${name}@${version}`;

  const exception = exceptions[name];
  if (exception && typeof exception === 'object' && exception.reason) {
    exceptionsUsed.push(`${label} — ${exception.licence}: ${exception.reason} (approved by ${exception.approvedBy})`);
    continue;
  }

  const declared = licencesOf(component);
  if (declared.length === 0) {
    failures.push(`${label}: no licence declared. Unknown licences block.`);
    continue;
  }

  for (const expression of declared) {
    for (const atom of atomsOf(expression)) {
      if (allowed.has(atom)) {
        cleared += 1;
        continue;
      }
      if (denied.has(atom)) {
        failures.push(`${label}: '${atom}' is on the deny list.`);
        continue;
      }
      if (serverOnly.has(atom)) {
        failures.push(
          `${label}: '${atom}' is weak copyleft, permitted only for server-side ` +
            'dependencies. This SBOM does not carry the dependency graph needed to ' +
            'prove the component is unreachable from ' +
            policy.browserWorkspaces.join(', ') +
            '. Emit the SBOM with its dependency graph, or move the dependency.',
        );
        continue;
      }
      failures.push(`${label}: '${atom}' is not classified in the licence policy.`);
    }
  }
}

console.log(`check-licences: ${components.length} components, ${cleared} licence atoms cleared.`);

if (exceptionsUsed.length > 0) {
  console.log('\nExceptions applied (each requires a named approver):');
  for (const line of exceptionsUsed) console.log(`  - ${line}`);
}

if (warnings.length > 0) {
  console.log('\nWarnings:');
  for (const line of warnings) console.log(`  - ${line}`);
}

if (failures.length > 0) {
  console.error(`\ncheck-licences: FAIL — ${failures.length} problem(s):`);
  for (const line of failures) console.error(`  - ${line}`);
  console.error(
    '\nResolve by removing the dependency, or by adding a classified entry to ' +
      'scripts/ci/licence-allowlist.json with a reason and an approver.',
  );
  process.exit(1);
}

console.log('\ncheck-licences: PASS');
