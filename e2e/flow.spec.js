import { test, expect } from "@playwright/test";
import { createParty } from "./helpers.js";

const people = (page) => page.locator("#slip .person");
const row = (page, name) => people(page).filter({ has: page.locator(".who", { hasText: new RegExp("^" + name) }) });

test("create a party, add a friend and a dish, lock the bill, mark paid", async ({ page }) => {
  await createParty(page, { title: "ทดสอบหารบิล", nick: "เอ" });
  await expect(page.locator("#steps")).toBeVisible();

  await page.locator("#addName").fill("บี");
  await page.locator("#addMemberForm button[type=submit]").click();
  await expect(page.locator("#memberList")).toContainText("บี");

  await page.locator("#iName").fill("หมู");
  await page.locator("#iPrice").fill("300");
  await page.locator("#itemForm button[type=submit]").click();
  await expect(page.locator("#itemList")).toContainText("หมู");
  await expect(page.locator("#stepHint")).toContainText("เหลือ 1 จานยังไม่มีใครติ๊ก");

  // Rough split before the lock: nobody can mark paid yet.
  await expect(row(page, "บี").locator(".due")).toHaveText("฿150");
  await expect(page.getByLabel("บี จ่ายแล้ว")).toBeDisabled();
  // PromptPay set before the lock: the QR waits for the lock and says so.
  await page.locator("#bPP").fill("0812345678");
  await page.locator("#bPP").blur();
  await expect(page.locator("#slip .qr-wait")).toContainText("QR พร้อมเพย์ของแต่ละคนจะขึ้นเมื่อบิลล็อก");
  await expect(page.locator("#slip .qr-box img")).toHaveCount(0);

  await page.locator("#itemList .pick", { hasText: "ทุกคน" }).click();
  await page.locator("#doneRow button", { hasText: "เลือกเสร็จแล้ว" }).click();
  await expect(page.locator("#memberList")).toContainText("เลือกเสร็จแล้ว");
  await expect(page.locator("#memberList")).toContainText("กำลังเลือก");

  // บี never opened the link: the host presses done for them from the overview.
  await page.locator("#overviewBtn").click();
  await expect(page.locator("#overview")).toBeVisible();
  await page.locator("#ovRows tr", { hasText: "บี" }).getByRole("button", { name: "เสร็จแทน" }).click();

  // The host completed the bill, so the host is the last person.
  await expect(page.locator("#lastDlg")).toBeVisible();
  await expect(page.locator("#lastPreview")).toContainText("- บี ฿150");
  await expect(page.locator("#lastPreview")).toContainText("จ่ายแล้ว\" ในลิงก์");
  await page.locator("#lastClose").click();

  await page.locator("#overviewBack").click();
  await expect(page.locator("#lockBar")).toContainText("บิลล็อกแล้ว");
  await expect(page.locator("#slip .qr-box img")).toBeVisible();
  await expect(page.locator("#slip .qr-wait")).toHaveCount(0);
  await page.getByLabel("บี จ่ายแล้ว").check();
  await expect(row(page, "บี")).toContainText("จ่ายแล้ว");

  await page.reload();
  await expect(page.getByLabel("บี จ่ายแล้ว")).toBeChecked();
  await expect(page.locator("#lastDlg")).toBeHidden(); // shown once only
});

test("two friends: the last one to press done gets the share popup; host unlock shows changed amounts", async ({ browser }) => {
  const hostCtx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const host = await hostCtx.newPage();
  const id = await createParty(host, { title: "ตี้สองคน", nick: "โฮสต์" });
  await host.locator("#iName").fill("ข้าวผัด");
  await host.locator("#iPrice").fill("100");
  await host.locator("#itemForm button[type=submit]").click();
  await host.locator("#iName").fill("น้ำ");
  await host.locator("#iPrice").fill("40");
  await host.locator("#itemForm button[type=submit]").click();
  await expect(host.locator("#itemList .item")).toHaveCount(2);

  const friendCtx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const friend = await friendCtx.newPage();
  await friend.goto("/#p-" + id);
  await friend.locator("#joinName").fill("เพื่อน");
  await friend.locator("#joinForm button[type=submit]").click();
  await expect(friend.locator("#meLine")).toContainText("เพื่อน");

  const itemRow = (page, name) => page.locator("#itemList .item", { hasText: name });
  await itemRow(host, "ข้าวผัด").locator(".pick", { hasText: "โฮสต์" }).click();
  await expect(itemRow(host, "ข้าวผัด").locator(".pick", { hasText: "โฮสต์" })).toHaveAttribute("aria-pressed", "true");
  await host.locator("#doneRow button", { hasText: "เลือกเสร็จแล้ว" }).click();
  await expect(host.locator("#stepHint")).toContainText("รอ");

  await expect(itemRow(friend, "น้ำ")).toBeVisible();
  await itemRow(friend, "น้ำ").locator(".pick", { hasText: "ทุกคน" }).click();
  await expect(itemRow(friend, "น้ำ").locator(".pick", { hasText: "เพื่อน" })).toHaveAttribute("aria-pressed", "true");
  await friend.locator("#doneRow button", { hasText: "เลือกเสร็จแล้ว" }).click();

  await expect(friend.locator("#lastDlg")).toBeVisible();
  await friend.locator("#lastShare").click(); // desktop: copies the text
  const copied = await friend.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("ตี้สองคน รวม ฿140");
  expect(copied).toContain("- เพื่อน ฿20");
  await expect(host.locator("#lastDlg")).toBeHidden();
  await expect(host.locator("#lockBar")).toContainText("บิลล็อกแล้ว");

  // Locked: the friend can't change ticks, but can pay.
  await expect(itemRow(friend, "ข้าวผัด").locator(".pick", { hasText: "เพื่อน" })).toBeDisabled();
  await friend.locator("#sideAct", { hasText: "จ่ายแล้ว" }).click();
  await expect(friend.locator("#stepHint")).toContainText("คุณจ่ายแล้ว");

  // The host unlocks to fix ข้าวผัด (the friend had some too) and locks again.
  await host.locator("#lockBar button", { hasText: "ปลดล็อก" }).click();
  await expect(host.locator("#lockBar")).toContainText("ยังเปลี่ยนได้");
  await itemRow(host, "ข้าวผัด").locator(".pick", { hasText: "เพื่อน" }).click();
  await host.locator("#doneRow button", { hasText: "แก้เสร็จแล้ว ล็อกบิล" }).click();
  await expect(host.locator("#lockBar")).toContainText("บิลล็อกแล้ว");

  await expect(row(friend, "เพื่อน")).toContainText("ยอดเปลี่ยนจาก ฿20 เป็น ฿70");
  await expect(friend.locator("#sideAct")).toHaveText("โอนเพิ่ม ฿50 แล้วกดยืนยัน");

  await hostCtx.close();
  await friendCtx.close();
});

test("phones show one step at a time with the main button at the bottom", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await createParty(page, { title: "ตี้มือถือ", nick: "มือถือ" });
  await expect(page.locator("#bottomBar")).toBeVisible();
  await expect(page.locator("#secItems")).toBeVisible();
  await expect(page.locator("#secBill")).toBeHidden();
  await expect(page.locator("#mainAct")).toHaveText("เลือกเสร็จแล้ว");

  await page.locator("#steps [data-go='3']").click();
  await expect(page.locator("#secBill")).toBeVisible();
  await expect(page.locator("#secItems")).toBeHidden();

  await page.locator("#helpBtn").click();
  await expect(page.locator("#helpDlg")).toBeVisible();
  await page.locator("#helpDlg button", { hasText: "เข้าใจแล้ว" }).click();
  await expect(page.locator("#helpDlg")).toBeHidden();
  await ctx.close();
});
