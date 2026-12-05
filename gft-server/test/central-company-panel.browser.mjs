import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

test("Central Companies hubs reuse each office line, search real linked companies and hide other-office tools", async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const source = await readFile(
      new URL("../../central-company-panel.js", import.meta.url),
      "utf8",
    );
    const adminHtml=await readFile(new URL('../../admin.html',import.meta.url),'utf8');
    const accessFunction=adminHtml.match(/function getEffectiveAccess\(\)\{[\s\S]*?\n\}/)[0];
    const menuFunction=adminHtml.match(/function buildMenu\(\)\{[\s\S]*?\n\}/)[0];
    for (const [role, line, grant] of [
      ["Companies Admin", "MANAGEMENT", "companies:manage"],
      ["Accountant", "ACCOUNTING", "bookkeeping:manage"],
      ["Finance Admin", "FINANCE", "finances:manage"],
    ]) {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      let denied = false;
      await page.route("https://fixture.test/**", (r) =>
        r.fulfill(
          denied
            ? { status: 403, json: { error: "Access denied" } }
            : new URL(r.request().url()).pathname === "/api/config/public"
              ? {
                  json: {
                    config: {
                      companies: [
                        { id: 2, name: "Public company A", color: "#f28a18" },
                      ],
                    },
                  },
                }
              : {
                  json: {
                    actor: { central: true, founder: false, lines: [line] },
                    companies: [
                      {
                        company_id: "uuid-A",
                        name: "Registered A",
                        public_id: "2",
                        system_id: "GFT-CO-A",
                      },
                      {
                        company_id: "uuid-B",
                        name: "Company B",
                        public_id: "3",
                        system_id: "GFT-CO-B",
                      },
                    ],
                  },
                },
        ),
      );
      await page.goto("https://fixture.test/page");
      await page.setContent('<div id="adminMenu"></div><div id="sec-dashboard"></div><div id="sec-companies"></div><div id="sec-officeCompanies"><div id="centralCompanyContent"></div></div>');
      await page.addScriptTag({ content: source });
      const admin = {
        role,
        deployment: { modules: ["dashboard"], permissions: [grant] },
      };
      await page.addScriptTag({content:'var currentAdmin='+JSON.stringify(admin)+';var ROLE_DEFS={};var ROLE_MANUALS={};function renderPermissionSummary(){}function refreshAuthorityGuards(){}'+accessFunction+menuFunction});
      await page.evaluate(()=>buildMenu());
      assert.equal(await page.locator('#menu-officeCompanies').count(),1);
      assert.equal(await page.locator('#menu-companies').count(),0);
      assert(await page.evaluate(()=>getEffectiveAccess().modules.has('officeCompanies')));
      assert.equal(
        await page.evaluate((a) => window.centralCompanyOffice(a).line, admin),
        line,
      );
      assert.equal(
        await page.evaluate(
          (a) =>
            window.centralCompanyOffice({
              ...a,
              deployment: { permissions: [] },
            }),
          admin,
        ),
        null,
      );
      assert.equal(
        await page.evaluate(
          (a) =>
            window.centralCompanyOffice({
              ...a,
              companyOffice: { line: "MANAGEMENT" },
            }),
          admin,
        ),
        null,
      );
      await page.evaluate((a) => window.loadCentralCompanyPanel(a), admin);
      assert.equal(await page.locator("article").count(), 2);
      const links = await page
        .locator('a[href^="company-office.html"]')
        .evaluateAll((es) => es.map((e) => e.getAttribute("href")));
      assert(links.length >= 10);
      assert(links.every((url) => url.includes("line=" + line)));
      assert.equal(
        await page
          .getByRole("link", { name: "Company website settings", exact: true })
          .count(),
        line === "MANAGEMENT" ? 1 : 0,
      );
      assert.equal(
        await page
          .getByRole("link", {
            name: "Monthly contribution reports",
            exact: true,
          })
          .count(),
        line === "ACCOUNTING" ? 2 : 0,
      );
      assert.equal(
        await page
          .getByRole("link", { name: "Ledger & trial balance", exact: true })
          .count(),
        line === "ACCOUNTING" ? 2 : 0,
      );
      await page.getByLabel("Find a company").fill("GFT-CO-B");
      assert.equal(await page.locator("article").count(), 1);
      assert.equal(
        await page.locator("article").getAttribute("data-company"),
        "uuid-B",
      );
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      denied = true;
      await page.evaluate((a) => window.loadCentralCompanyPanel(a), admin);
      assert.equal(await page.locator("article").count(), 0);
      assert.equal(
        await page.getByText("Access denied", { exact: true }).count(),
        1,
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
