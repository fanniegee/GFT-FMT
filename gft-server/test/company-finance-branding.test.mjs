import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { brandCompanyWallets } from "../src/company-wallet-branding.js";
test("Wallet branding uses stable catalogue IDs and leaves financial fields untouched", async () => {
  const rows = [
    {
      company_id: "A",
      public_company_id: "2",
      name: "Registered name",
      wallet_id: null,
      balance: null,
    },
    {
      company_id: "B",
      public_company_id: null,
      name: "Same display name",
      wallet_id: "wallet-B",
      balance: "0.00",
      currency: "USD",
      currency_total: "0.00",
    },
  ];
  const branded = await brandCompanyWallets(
    async () => ({
      rows: [
        {
          config_value: {
            companies: [
              {
                id: 2,
                name: "Updated company",
                logo: "assets/company2.png",
                color: "#f28a18",
                info: "Restaurant",
              },
            ],
          },
        },
      ],
    }),
    rows,
  );
  assert.equal(branded[0].name, "Updated company");
  assert.equal(branded[0].registered_name, "Registered name");
  assert.equal(branded[0].balance, null);
  assert.equal(branded[0].wallet_id, null);
  assert.equal(branded[1].name, "Same display name");
  assert.equal(branded[1].logo, "");
  assert.equal(branded[1].balance, "0.00");
  assert.equal(rows[0].name, "Registered name");
});
test("Finance cards show current brand, top trim and true empty balances; refresh picks up authorised settings edits", async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 800 },
    });
    let name = "Company A",
      color = "#f28a18",
      logo = "assets/company2.png",
      denied = false;
    await page.route("https://fixture.test/**", (r) =>
      r.request().resourceType() === "image"
        ? r.fulfill({
            contentType: "image/png",
            body: Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
              "base64",
            ),
          })
        : r.fulfill(
            denied
              ? { status: 403, json: { error: "Forbidden" } }
              : {
                  json: {
                    wallets: [
                      {
                        name,
                        color,
                        logo,
                        info: "Restaurant",
                        wallet_id: null,
                        balance: null,
                      },
                      {
                        name: "Unfunded account",
                        color: "#112233",
                        wallet_id: "wallet",
                        balance: null,
                        currency: "USD",
                      },
                    ],
                  },
                },
          ),
    );
    await page.goto("https://fixture.test/page");
    await page.setContent(
      '<div id="finCompanyGrid" style="display:grid;grid-template-columns:1fr"></div>',
    );
    await page.addScriptTag({
      content: await readFile(
        new URL("../../company-finance-cards.js", import.meta.url),
        "utf8",
      ),
    });
    await page.evaluate(() =>
      window.renderCompanyFinanceCards(
        document.getElementById("finCompanyGrid"),
      ),
    );
    assert.equal(
      await page.getByText("Wallet not assigned", { exact: true }).count(),
      1,
    );
    assert.equal(
      await page
        .getByText("No ledger balance recorded", { exact: true })
        .count(),
      1,
    );
    assert.equal(
      await page.locator(".company-finance-card img").getAttribute("src"),
      logo,
    );
    const trim = await page
      .locator(".company-finance-card")
      .first()
      .evaluate((e) => ({
        top: getComputedStyle(e).borderTopColor,
        left: getComputedStyle(e).borderLeftWidth,
      }));
    assert.equal(trim.top, "rgb(242, 138, 24)");
    assert.equal(trim.left, "1px");
    name = "Updated company name";
    color = "#123456";
    logo = "assets/replacement.png";
    await page.evaluate(() =>
      window.dispatchEvent(new Event("gft-branding-updated")),
    );
    await page.getByRole("heading", { name }).waitFor();
    assert.equal(await page.locator("img").getAttribute("src"), logo);
    assert.equal(
      await page
        .locator(".company-finance-card")
        .first()
        .evaluate((e) => getComputedStyle(e).borderTopColor),
      "rgb(18, 52, 86)",
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    denied = true;
    await page.evaluate(() =>
      window.renderCompanyFinanceCards(
        document.getElementById("finCompanyGrid"),
      ),
    );
    assert.equal(await page.locator(".company-finance-card").count(), 0);
  } finally {
    await browser.close();
  }
});
