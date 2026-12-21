// The "pick, wait, pay" flow of a party. Pure functions shared by the API and the browser.
//
// A party created with v >= 2 uses the flow:
//   1. everyone ticks the dishes they ate and presses "เลือกเสร็จแล้ว" (member.done)
//   2. the bill locks by itself once every member is done AND every dish has someone ticked
//   3. after the lock, people pay and press "จ่ายแล้ว"
// Older parties (no v) keep working the old way: no done buttons, no lock.

export const FLOW_VERSION = 2;
export const usesFlow = (p) => !!p && Number(p.v) >= FLOW_VERSION;

// Fields of a party that change how much people owe. They can't change while the bill is locked.
export const AMOUNT_FIELDS = ["service", "vat", "round", "discount", "discounts"];

// The host is whoever created the party. Older parties have no hostId: fall back to the
// person who paid the shop, then to whoever joined first.
export function hostIdOf(p, ms) {
  const has = (id) => id && ms.some((m) => m.id === id);
  if (has(p.hostId)) return p.hostId;
  if (has(p.payerId)) return p.payerId;
  const first = [...ms].sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0))[0];
  return first ? first.id : "";
}

// Dishes that nobody (among current members) has ticked yet.
export function untickedItems(ms, its) {
  const ids = new Set(ms.map((m) => m.id));
  return its.filter((it) => !(it.shares || []).some((i) => ids.has(i)));
}

export function flowState(p, ms, its) {
  const waiting = ms.filter((m) => !m.done);
  const unticked = untickedItems(ms, its);
  const ready = ms.length > 0 && its.length > 0 && !waiting.length && !unticked.length;
  return { locked: !!p.locked, reopened: !!p.reopened, waiting, unticked, ready };
}

// Whether the server should lock the bill now.
export function shouldLock(p, ms, its) {
  if (!usesFlow(p) || p.locked || p.reopened) return false;
  return flowState(p, ms, its).ready;
}

// Which step a person is on: 1 tick dishes, 2 wait for friends, 3 pay.
export function stepFor(p, ms, its, meId) {
  if (p.locked) return 3;
  const me = ms.find((m) => m.id === meId);
  return me && me.done ? 2 : 1;
}

// Text the last person shares to the group chat once the bill locks.
export function shareText({ p, rows, grand, payer, link, baht }) {
  const lines = [`🍚 ${p.title || "ตี้ข้าว"} รวม ${baht(grand)}`];
  for (const r of rows) {
    const isPayer = payer && r.m.id === payer.id;
    lines.push(`- ${r.m.name} ${baht(r.due)}${isPayer ? " (คนจ่ายร้าน)" : r.m.paid ? " ✓ จ่ายแล้ว" : ""}`);
  }
  if (payer) {
    lines.push("", "โอนให้ " + payer.name + (p.promptpay ? " พร้อมเพย์ " + p.promptpay : ""));
  }
  lines.push("", "ดูยอดของตัวเอง: " + link, "โอนแล้วกลับมากด \"จ่ายแล้ว\" ในลิงก์ด้วยนะ");
  return lines.join("\n");
}
