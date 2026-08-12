/**
 * Freeze test for the capability vocabulary and the 7 × 16 preset matrix.
 *
 * This test exists to FAIL when someone changes a preset. That is the point:
 * `packages/contracts/**` is owned by @backend @frontend @security, so a
 * failure here forces the change through a Security review and a new
 * `policy_version` instead of quietly redefining what an issued grant means.
 *
 * Do not regenerate the snapshot to make this pass.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import snapshot from "./presets.snapshot.json" with { type: "json" };
import {
  ALL_CAPABILITIES_MASK,
  CAPABILITIES,
  CAPABILITY_BIT,
  RESERVED_CAPABILITY_BITS,
  RESERVED_CAPABILITY_MASK,
  assertCapabilityMask,
  decodeCapabilities,
  encodeCapabilities,
} from "./capabilities.js";
import {
  POLICY_DIGEST_SHA256,
  POLICY_VERSION,
  POLICY_VERSION_LABEL,
  PRESETS,
  PRESET_IDS,
  canonicalPolicyDigestInput,
} from "./presets.js";

describe("capability vocabulary", () => {
  it("has exactly 16 capabilities", () => {
    expect(CAPABILITIES).toHaveLength(16);
    expect(new Set(CAPABILITIES).size).toBe(16);
  });

  it("does not contain autofill", () => {
    expect((CAPABILITIES as readonly string[]).includes("autofill")).toBe(false);
  });

  it("reserves bit 2 for autofill and never reuses it", () => {
    expect(RESERVED_CAPABILITY_BITS["autofill"]).toBe(2);
    expect(RESERVED_CAPABILITY_MASK).toBe(0b100);
    expect(Object.values(CAPABILITY_BIT)).not.toContain(2);
    expect((ALL_CAPABILITIES_MASK & RESERVED_CAPABILITY_MASK) >>> 0).toBe(0);
  });

  it("matches the frozen bit assignment", () => {
    expect(CAPABILITY_BIT).toEqual(snapshot.capabilityBits);
    expect([...CAPABILITIES]).toEqual(snapshot.capabilityOrder);
    expect(RESERVED_CAPABILITY_BITS).toEqual(snapshot.reservedBits);
  });

  it("rejects a mask that sets the reserved autofill bit", () => {
    expect(() => assertCapabilityMask(RESERVED_CAPABILITY_MASK)).toThrowError(/autofill/);
  });

  it("round-trips every capability through the uint32 codec", () => {
    for (const c of CAPABILITIES) {
      expect(decodeCapabilities(encodeCapabilities([c]))).toEqual([c]);
    }
    expect(decodeCapabilities(ALL_CAPABILITIES_MASK)).toEqual([...CAPABILITIES]);
  });
});

describe("preset matrix", () => {
  it("has exactly 7 presets in frozen order", () => {
    expect([...PRESET_IDS]).toEqual(snapshot.presetOrder);
    expect(PRESET_IDS).toHaveLength(7);
  });

  it("matches the frozen 7 x 16 matrix cell for cell", () => {
    for (const id of PRESET_IDS) {
      for (const cap of CAPABILITIES) {
        const expected = (snapshot.matrix as Record<string, Record<string, boolean>>)[id]?.[cap];
        const actual = PRESETS[id].capabilities.includes(cap);
        expect(
          actual,
          `preset ${id} capability ${cap} changed — this requires a new policy_version and Security review`,
        ).toBe(expected);
      }
    }
  });

  it("matches the frozen masks", () => {
    for (const id of PRESET_IDS) {
      const hex = `0x${PRESETS[id].mask.toString(16).padStart(8, "0")}`;
      expect(hex).toBe((snapshot.masks as Record<string, string>)[id]);
    }
  });

  it("keeps preset masks monotonically nested along the intended ladder", () => {
    // no_access ⊂ copy_only ⊂ view ⊂ edit ⊂ contributor ⊂ manager ⊂ owner
    const ladder = [...PRESET_IDS];
    for (let i = 1; i < ladder.length; i += 1) {
      const lower = PRESETS[ladder[i - 1]!].mask;
      const higher = PRESETS[ladder[i]!].mask;
      expect((lower & higher) >>> 0, `${ladder[i - 1]} is not a subset of ${ladder[i]}`).toBe(lower);
    }
  });

  it("grants no preset a reserved bit", () => {
    for (const id of PRESET_IDS) {
      expect((PRESETS[id].mask & RESERVED_CAPABILITY_MASK) >>> 0).toBe(0);
    }
  });
});

describe("policy digest", () => {
  it("matches the frozen sha256", () => {
    const digest = createHash("sha256").update(canonicalPolicyDigestInput(), "utf8").digest("hex");
    expect(digest).toBe(POLICY_DIGEST_SHA256);
    expect(digest).toBe(snapshot.digestSha256);
  });

  it("matches the frozen policy version", () => {
    expect(POLICY_VERSION).toBe(snapshot.policyVersion);
    expect(POLICY_VERSION_LABEL).toBe(snapshot.policyVersionLabel);
  });
});
