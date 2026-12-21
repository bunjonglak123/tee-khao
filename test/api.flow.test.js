import { describe, it, expect, beforeEach } from "vitest";
import { hasDb, resetDb } from "./helpers/db.js";
import { call } from "./helpers/http.js";
import parties from "../api/parties.js";
import party from "../api/party.js";

const post = (body) => call(party, { method: "POST", body });

describe.skipIf(!hasDb)("lock flow", () => {
  let id, a, b, st;
  const ok = async (body) => {
    const r = await post({ id, ...body });
    expect(r.statusCode, JSON.stringify(r.body)).toBe(200);
    st = r.body;
    return r.body;
  };
  const item = (name) => st.items.find((i) => i.name === name);
  const member = (mid) => st.members.find((m) => m.id === mid);

  beforeEach(async () => {
    await resetDb();
    const c = (await call(parties, { method: "POST", body: { title: "ตี้", nick: "เอ" } })).body;
    id = c.id; a = c.memberId;
    await ok({ op: "addMember", name: "บี", mid: "bbbbbbbbbbbbbbbb" });
    b = "bbbbbbbbbbbbbbbb";
    await ok({ op: "addItems", items: [{ name: "หมู", price: 300, qty: 1, shares: [a] }, { name: "น้ำ", price: 40, qty: 1, shares: [] }] });
  });

  it("new parties start with the flow, the creator as host, nobody done", () => {
    expect(st.party.v).toBe(2);
    expect(st.party.hostId).toBe(a);
    expect(st.party.locked).toBe(false);
    expect(member(a).done).toBe(false);
    expect(member(b).done).toBe(false);
  });

  it("locks once everyone is done and every dish is ticked, naming the last person", async () => {
    await ok({ op: "setDone", mid: a, done: true });
    await ok({ op: "setDone", mid: b, done: true });
    expect(st.party.locked).toBe(false); // น้ำ has nobody yet
    await ok({ op: "shareAll", iid: item("น้ำ").id, by: b });
    expect(item("น้ำ").shares.sort()).toEqual([a, b].sort());
    expect(st.party.locked).toBe(true);
    expect(st.party.lockedBy).toBe(b);
  });

  it("names whoever pressed done last", async () => {
    await ok({ op: "toggleShare", iid: item("น้ำ").id, mid: b, by: b });
    await ok({ op: "setDone", mid: b, done: true });
    await ok({ op: "setDone", mid: a, done: true });
    expect(st.party.locked).toBe(true);
    expect(st.party.lockedBy).toBe(a);
  });

  it("lets the host press done for a friend who never opened the link; the host is then the last person", async () => {
    await ok({ op: "shareAll", iid: item("น้ำ").id, by: a });
    await ok({ op: "setDone", mid: a, done: true, by: a });
    await ok({ op: "setDone", mid: b, done: true, by: a });
    expect(st.party.locked).toBe(true);
    expect(st.party.lockedBy).toBe(a);
  });

  it("lets the host remove someone who didn't come, which can complete the bill", async () => {
    await ok({ op: "toggleShare", iid: item("น้ำ").id, mid: a, by: a });
    await ok({ op: "setDone", mid: a, done: true });
    await ok({ op: "removeMember", mid: b, by: a });
    expect(st.party.locked).toBe(true);
    expect(st.party.lockedBy).toBe(a);
  });

  describe("once locked", () => {
    beforeEach(async () => {
      await ok({ op: "shareAll", iid: item("น้ำ").id, by: a });
      await ok({ op: "setDone", mid: a, done: true });
      await ok({ op: "setDone", mid: b, done: true });
      expect(st.party.locked).toBe(true);
    });

    it.each([
      ["toggleShare", () => ({ iid: item("หมู").id, mid: b })],
      ["shareAll", () => ({ iid: item("หมู").id })],
      ["addItems", () => ({ items: [{ name: "ไข่", price: 10 }] })],
      ["updateItem", () => ({ iid: item("หมู").id, fields: { price: 1 } })],
      ["removeItem", () => ({ iid: item("หมู").id })],
      ["addMember", () => ({ name: "ซี" })],
      ["removeMember", () => ({ mid: b })],
      ["setDone", () => ({ mid: a, done: false })],
      ["patch", () => ({ fields: { service: true } })],
    ])("refuses %s", async (op, args) => {
      const r = await post({ id, op, ...args() });
      expect(r.statusCode).toBe(409);
    });

    it("still allows paying, the payer and PromptPay details and the title", async () => {
      await ok({ op: "patch", fields: { payerId: a, promptpay: "0812345678", title: "ตี้ใหม่" } });
      await ok({ op: "setPaid", mid: b, paid: true });
      expect(member(b).paid).toBe(true);
      expect(member(b).paidDue).toBe(20); // น้ำ 40 split by two
    });

    it("unlocks for a fix, stays open until someone presses done again, then locks with the new amounts", async () => {
      await ok({ op: "patch", fields: { payerId: a } });
      await ok({ op: "setPaid", mid: b, paid: true });
      await ok({ op: "unlock", by: a });
      expect(st.party.locked).toBe(false);
      expect(st.party.reopened).toBe(true);
      await ok({ op: "toggleShare", iid: item("หมู").id, mid: b, by: a });
      expect(st.party.locked).toBe(false); // still open while the fix is made
      await ok({ op: "setDone", mid: a, done: true });
      expect(st.party.locked).toBe(true);
      expect(st.party.reopened).toBe(false);
      // บี paid 20 before; now หมู is shared too, so their share is 170. paidDue keeps the old 20.
      expect(member(b).paid).toBe(true);
      expect(member(b).paidDue).toBe(20);
    });
  });

  it("refuses paid before the lock", async () => {
    const r = await post({ id, op: "setPaid", mid: b, paid: true });
    expect(r.statusCode).toBe(409);
  });
});

describe.skipIf(!hasDb)("parties from before the flow", () => {
  it("keep paying without a lock and have no done button", async () => {
    const s = await resetDb();
    const c = (await call(parties, { method: "POST", body: { title: "เก่า", nick: "เอ" } })).body;
    await s`update teekhao.parties set data = data - 'v' - 'hostId' - 'locked' where id = ${c.id}`;
    const paid = await post({ id: c.id, op: "setPaid", mid: c.memberId, paid: true });
    expect(paid.statusCode).toBe(200);
    expect(paid.body.party.locked).toBeUndefined();
    expect((await post({ id: c.id, op: "setDone", mid: c.memberId, done: true })).statusCode).toBe(400);
  });
});
