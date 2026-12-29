import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-progress-test-"));
process.env.DATABASE_PATH = path.join(tmpDir, "test.db");

const { getSetupProgress, setSetupStepCompleted } = await import("@/lib/queries");
const { db } = await import("@/lib/db");

describe("setup progress store", () => {
  beforeAll(() => {
    db().prepare("DELETE FROM settings WHERE key = 'setup-progress'").run();
  });

  it("starts empty", () => {
    expect(getSetupProgress()).toEqual([]);
  });

  it("stores a completed step and reads it back", () => {
    expect(setSetupStepCompleted("business-entity", true)).toEqual(["business-entity"]);
    expect(getSetupProgress()).toEqual(["business-entity"]);
  });

  it("does not duplicate a step marked twice", () => {
    setSetupStepCompleted("business-entity", true);
    expect(getSetupProgress()).toEqual(["business-entity"]);
  });

  it("removes a step when unchecked", () => {
    setSetupStepCompleted("payments-live", true);
    expect(setSetupStepCompleted("payments-live", false)).toEqual(["business-entity"]);
    expect(getSetupProgress()).toEqual(["business-entity"]);
  });

  it("rejects blank and oversized ids", () => {
    expect(() => setSetupStepCompleted("   ", true)).toThrow();
    expect(() => setSetupStepCompleted("x".repeat(121), true)).toThrow();
  });

  it("survives corrupt stored JSON without throwing", () => {
    db().prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('setup-progress', ?)").run("{not json");
    expect(getSetupProgress()).toEqual([]);
  });
});
