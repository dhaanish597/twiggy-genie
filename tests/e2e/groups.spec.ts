import { expect, test } from "@playwright/test";

test("Two independent diners share an invite and the host confirms the updated bill", async ({
  page: host,
  browser,
  baseURL,
}) => {
  const guest = await browser.newPage({ baseURL, viewport: { width: 360, height: 800 } });
  try {
    await host.goto("/groups");
    await host.getByRole("button", { name: /Try Instant Demo/i }).click();
    await host.getByRole("button", { name: "Create shared order" }).click();
    await expect(host.getByRole("button", { name: "Copy invite link" })).toBeVisible();
    await guest.goto(host.url());
    await guest.getByRole("button", { name: /Try Instant Demo/i }).click();
    await guest.getByLabel("Your name").fill("Guest");
    await guest.getByRole("button", { name: "Join group" }).click();
    await guest.getByLabel("Compatible dishes").selectOption("D0001");
    await guest.getByRole("button", { name: "Add to group" }).click();
    await expect(guest.getByText("Group total · ₹343")).toBeVisible();
    expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await expect(guest.getByRole("button", { name: "Review group order" })).toHaveCount(0);
    await expect(host.getByText("Group total · ₹343")).toBeVisible({ timeout: 9000 });
    await host.getByRole("button", { name: "Review group order" }).click();
    await expect(host.getByText("Confirm your order")).toBeVisible();
    await guest.getByRole("button", { name: "Increase Mysore Masala Dosa" }).click();
    await expect(host.getByText("Confirm your order")).toHaveCount(0, { timeout: 9000 });
    await expect(host.getByText("Group total · ₹686")).toBeVisible();
    await host.getByRole("button", { name: "Review group order" }).click();
    await host.getByRole("button", { name: /Place order/i }).click();
    await expect(host.getByText(/Live Tracking/i).first()).toBeVisible();
    await guest.reload();
    await expect(guest.getByText(/Bengaluru .* ordered/)).toBeVisible();
  } finally {
    await guest.close();
  }
});
