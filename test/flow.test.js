import { describe, it, expect } from "vitest";
import { flowState, hostIdOf, shareText, shouldLock, stepFor, untickedItems, usesFlow } from "../lib/flow.js";

const ms = [{ id: "a", name: "เอ", joinedAt: 1, done: true }, { id: "b", name: "บี", joinedAt: 2, done: true }];
const its = [{ id: "x", shares: ["a"] }, { id: "y", shares: ["a", "b"] }];
const p = { v: 2 };

describe("flow", () => {
  it("only parties from v2 use it", () => {
    expect(usesFlow({})).toBe(false);
    expect(usesFlow({ v: 2 })).toBe(true);
  });
  it("locks when everyone is done and every dish has someone", () => {
    expect(shouldLock(p, ms, its)).toBe(true);
  });
  it("waits for people who haven't pressed done", () => {
    const m2 = [ms[0], { ...ms[1], done: false }];
    expect(shouldLock(p, m2, its)).toBe(false);
    expect(flowState(p, m2, its).waiting.map((m) => m.id)).toEqual(["b"]);
  });
  it("waits while a dish has nobody ticked (ticks of removed people don't count)", () => {
    const i2 = [...its, { id: "z", shares: ["gone"] }];
    expect(untickedItems(ms, i2).map((i) => i.id)).toEqual(["z"]);
    expect(shouldLock(p, ms, i2)).toBe(false);
  });
  it("does not lock an empty bill, a legacy party, a locked one or one the host reopened", () => {
    expect(shouldLock(p, ms, [])).toBe(false);
    expect(shouldLock(p, [], its)).toBe(false);
    expect(shouldLock({}, ms, its)).toBe(false);
    expect(shouldLock({ v: 2, locked: true }, ms, its)).toBe(false);
    expect(shouldLock({ v: 2, reopened: true }, ms, its)).toBe(false);
  });
  it("finds the host: hostId, else payer, else first to join", () => {
    expect(hostIdOf({ hostId: "b" }, ms)).toBe("b");
    expect(hostIdOf({ hostId: "gone", payerId: "b" }, ms)).toBe("b");
    expect(hostIdOf({}, ms)).toBe("a");
    expect(hostIdOf({}, [])).toBe("");
  });
  it("puts each person on their step", () => {
    const m2 = [ms[0], { ...ms[1], done: false }];
    expect(stepFor(p, m2, its, "b")).toBe(1);
    expect(stepFor(p, m2, its, "a")).toBe(2);
    expect(stepFor({ v: 2, locked: true }, m2, its, "b")).toBe(3);
    expect(stepFor(p, m2, its, null)).toBe(1);
  });
  it("builds the text the last person sends to the group", () => {
    const rows = [{ m: ms[0], due: 150 }, { m: { ...ms[1], paid: true }, due: 120 }];
    const t = shareText({ p: { title: "หมูกระทะ", promptpay: "0812345678" }, rows, grand: 270, payer: ms[0], link: "https://x/#p-1", baht: (n) => "฿" + n });
    expect(t).toContain("หมูกระทะ รวม ฿270");
    expect(t).toContain("- เอ ฿150 (คนจ่ายร้าน)");
    expect(t).toContain("- บี ฿120 ✓ จ่ายแล้ว");
    expect(t).toContain("โอนให้ เอ พร้อมเพย์ 0812345678");
    expect(t).toContain("https://x/#p-1");
    expect(t).toContain("จ่ายแล้ว\" ในลิงก์");
  });
});
