import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, who: string, password = "test-password") {
  await page.goto("/login");
  await page.getByLabel("Email").fill(`${who}@example.test`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}
const post = (page: Page, url: string, data: object) => page.request.post(url, { data });

test("signed-out visitors and unknown accounts get nothing", async ({ page, request }) => {
  await page.goto("/cases/RF-2048");
  await expect(page).toHaveURL(/\/login$/);
  expect((await request.post("/api/cases/RF-2050/actions", { data: { version: 2, action: { type: "approve" } } })).status()).toBe(401);
  expect((await request.post("/api/session", { data: { actorId: "meera" } })).status()).toBe(403);
  await signIn(page, "meera", "wrong");
  await expect(page.getByText("That email and password do not match.")).toBeVisible();
  await signIn(page, "stranger");
  await page.goto("/queue");
  await expect(page).toHaveURL(/\/login$/);
});

test("the signed-in role is enforced, and a cookie cannot change it", async ({ page, context }) => {
  await signIn(page, "arjun");
  await expect(page.getByRole("heading", { name: "Command Center" })).toBeVisible();
  await context.addCookies([{ name: "ac_actor", value: "meera", url: process.env.APP_URL! }]);
  await page.goto("/cases/RF-2061");
  await expect(page.getByText("Arjun Rao, Reviewer")).toBeVisible();
  await expect(page.getByLabel("Acting as")).toHaveCount(0);
  const over = await post(page, "/api/cases/RF-2061/actions", { version: 2, action: { type: "approve" } });
  expect(over.status()).toBe(403);
  expect((await post(page, "/api/policy", { op: "preview" })).status()).toBe(403);
  expect((await post(page, "/api/roles", { targetId: "arjun", role: "supervisor" })).status()).toBe(403);
  expect((await post(page, "/api/reset", {})).status()).toBe(403);
});

test("approval is stored in the real database, and a retry does not repeat it", async ({ page }) => {
  await signIn(page, "meera");
  await expect(page.getByRole("heading", { name: "Command Center" })).toBeVisible();
  await page.goto("/cases/RF-2050");
  await page.getByRole("button", { name: "Approve refund" }).click();
  await page.getByRole("button", { name: "Approve ₹899" }).click();
  await expect(page.getByText("₹899 refunded by Meera Nair")).toBeVisible();
  const again = await post(page, "/api/cases/RF-2050/actions", { version: 2, action: { type: "approve" }, key: "retry-key-123" });
  expect(again.status()).toBe(409);
  await page.goto("/audit?q=RF-2050");
  await expect(page.getByRole("cell", { name: /Simulated refund recorded/ })).toHaveCount(1);
});

test("an auditor reads; an administrator changes policy; sign-out ends access", async ({ page }) => {
  await signIn(page, "sana");
  await expect(page.getByRole("heading", { name: "Command Center" })).toBeVisible();
  await page.goto("/cases/RF-2048");
  await expect(page.getByText(/Auditors can read everything/)).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/queue");
  await expect(page).toHaveURL(/\/login$/);
  await signIn(page, "dev");
  await expect(page.getByRole("heading", { name: "Command Center" })).toBeVisible();
  await page.goto("/policy");
  await page.getByLabel("Grace days").fill("5");
  await page.getByLabel("What changed and why").fill("Longer grace period");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByRole("button", { name: "Test against open cases" }).click();
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText(/is now in force/)).toBeVisible();
});
