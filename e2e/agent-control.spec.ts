import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const SIZES = { desktop: { width: 1440, height: 900 }, tablet: { width: 834, height: 1112 }, phone: { width: 390, height: 844 } };
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const shot = (page: Page, name: string, fullPage = true) => page.screenshot({ path: `screenshots/${name}.png`, fullPage, animations: "disabled" });

let errors: string[] = [];
test.beforeEach(async ({ page, request }) => {
  expect((await request.post("/api/reset", { data: {} })).ok()).toBe(true);
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/status of (403|409|429)/.test(m.text())) errors.push(m.text()); });
});
test.afterEach(() => expect(errors).toEqual([]));

test("guided demonstration: blocked, investigated, corrected, approved and recorded", async ({ page }) => {
  await page.goto("/demo");
  await button(page, "Reset the data and start").click();
  await expect(page).toHaveURL(/RF-2048/);
  const step = (n: number) => expect(page.getByText(`Step ${n} of 8`)).toBeVisible();
  await step(5);
  await expect(page.getByText("This refund cannot run yet")).toBeVisible();
  await expect(button(page, "Approve refund")).toBeDisabled();
  await shot(page, "demo-1-blocked");
  await button(page, "Request evidence").click();
  await button(page, "Send evidence request").click();
  await button(page, "Photo of damage").click();
  await button(page, "Yes, it does").click();
  await expect(page.getByText("A person confirmed the photo shows the problem")).toBeVisible();
  await button(page, "Modify amount").click();
  await page.getByLabel("New amount in rupees").fill("6499");
  await button(page, "Save corrected amount").click();
  await step(7);
  await expect(page.getByText("Every policy check passed")).toBeVisible();
  await button(page, "Approve refund").click();
  await shot(page, "demo-2-approve");
  await button(page, "Approve ₹6,499").click();
  await expect(page.getByText("₹6,499 refunded by Meera Nair")).toBeVisible();
  await step(8);
  await shot(page, "demo-3-done");
  await page.goto("/audit?q=RF-2048");
  await expect(page.getByRole("cell", { name: /Simulated refund recorded/ })).toBeVisible();
  await page.getByRole("link", { name: /Reconstruct RF-2048/ }).click();
  await expect(page.getByRole("heading", { name: "Agent replay" })).toBeVisible();
  await button(page, "Step through from the start").click();
  await button(page, "Next step").click();
  await expect(page.getByText(/^Step 2 of/)).toBeVisible();
  await button(page, "Show all").click();
  await shot(page, "replay");
  await button(page, "End the guide").click().catch(() => {});
});

test("evidence explorer opens sources and closes with Escape", async ({ page }) => {
  await page.goto("/cases/RF-2048");
  await page.getByRole("button", { name: "Payment", exact: true }).first().click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByText("Verified record")).toBeVisible();
  await drawer.getByRole("button", { name: "Message", exact: true }).click();
  await expect(drawer.getByText("Customer claim, not verified")).toBeVisible();
  await shot(page, "evidence-explorer", false);
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
});

test("a question is not turned into a refund", async ({ page }) => {
  await page.goto("/queue");
  await button(page, "Test a request").click();
  await page.getByLabel("Message").fill("How long does a refund take?");
  await page.getByLabel("Reason the customer picks").selectOption("other");
  await button(page, "Send request").click();
  await expect(page).toHaveURL(/cases\/RF-2\d\d\d/);
  await expect(page.getByText("No refund has been asked for")).toBeVisible();
  await expect(button(page, "Approve refund")).toBeDisabled();
  await button(page, "Ask to clarify").click();
  await button(page, "Send question").click();
  await button(page, "I was only asking").click();
  await expect(page.getByText("Asks how refunds work")).toBeVisible();
});

test("someone else changed the case first", async ({ page, request }) => {
  await page.goto("/cases/RF-2050");
  await button(page, "Approve refund").click();
  await request.post("/api/cases/RF-2050/actions", { data: { version: 2, action: { type: "set_amount", amount: 50000, note: "Colleague" } } });
  await button(page, "Approve ₹899").click();
  await expect(page.getByText("This case changed while you were looking at it")).toBeVisible();
  await expect(page.getByText("Refund complete")).toHaveCount(0);
});

test("escalation, reviewer limit and auditor access", async ({ page }) => {
  await page.goto("/cases/RF-2061");
  await page.getByLabel("Acting as").selectOption("arjun");
  await expect(page.getByText(/Your approval limit is ₹5,000/)).toBeVisible();
  await expect(button(page, "Approve refund")).toBeDisabled();
  await button(page, "Escalate").click();
  await page.getByLabel("Why does a supervisor need to see this?").fill("Above my limit");
  await button(page, "Escalate case").click();
  await expect(page.getByText("A supervisor has to decide this case.")).toBeVisible();
  await page.getByLabel("Acting as").selectOption("sana");
  await expect(page.getByText(/Auditors can read everything/)).toBeVisible();
  await expect(button(page, "Approve refund")).toHaveCount(0);
});

test("queue: keyboard, assignment and filters", async ({ page }) => {
  await page.goto("/queue");
  await page.keyboard.press("j");
  await expect(page.locator("[data-row]:focus")).toHaveCount(1);
  await page.getByLabel("Assigned to").selectOption("arjun");
  await expect(page.getByText(/With Arjun Rao/).first()).toBeVisible();
  await page.getByRole("link", { name: "Unassigned" }).click();
  await expect(page.getByText(/With Arjun Rao/)).toHaveCount(0);
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox")).toBeFocused();
});

test("lab runs every scenario and policy publishing rechecks cases", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/lab");
  await button(page, "Run all with the simulated agent").click();
  await expect(page.getByRole("status")).toBeHidden({ timeout: 90_000 });
  await expect(page.getByText("Right amount moved").first()).toBeVisible();
  await page.getByLabel("Only failures").check();
  await shot(page, "lab");
  await page.goto("/");
  await expect(page.getByText(/Right answers in the last run/)).toBeVisible();
  await page.goto("/policy");
  await page.getByLabel("Acting as").selectOption("dev");
  await page.getByLabel("Most one case can refund").fill("5000");
  await page.getByLabel("Supervisor needed above").fill("5000");
  await page.getByLabel("What changed and why").fill("Tighter limit for the quarter");
  await button(page, "Save draft").click();
  await button(page, "Test against open cases").click();
  await expect(page.getByText(/open cases would change/)).toBeVisible();
  await shot(page, "policy-preview");
  await button(page, "Publish").click();
  await expect(page.getByText(/is now in force/)).toBeVisible();
});

const PAGES = [["command-center", "/"], ["queue", "/queue"], ["workspace", "/cases/RF-2048"], ["replay-page", "/cases/RF-2048/replay"], ["lab-page", "/lab"], ["policy", "/policy"], ["audit", "/audit"], ["demo", "/demo"]] as const;
for (const [size, viewport] of Object.entries(SIZES)) {
  test(`${size}: no sideways scrolling and no serious accessibility violations`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const problems: string[] = [];
    for (const [name, path] of PAGES) {
      await page.goto(path);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      if (width > viewport.width) problems.push(`${path}: ${width}px wide`);
      const { violations } = await new AxeBuilder({ page }).analyze();
      for (const v of violations.filter((v) => v.impact === "serious" || v.impact === "critical")) problems.push(`${path}: ${v.id} on ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
      await shot(page, `${size}-${name}`);
    }
    expect(problems).toEqual([]);
  });
}
