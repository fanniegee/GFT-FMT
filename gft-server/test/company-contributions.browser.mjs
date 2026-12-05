import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

test("Admin contribution navigation and reports remain separate from site settings and trading", async () => {
  const html = await readFile(
    new URL("../../admin.html", import.meta.url),
    "utf8",
  );
  assert.equal(html.match(/id="companyContributions"/g).length, 1);
  assert(
    html.indexOf('id="companyContributions"') >
      html.indexOf('id="sec-companies"'),
  );
  assert.match(
    html,
    /Clinic contact settings<\/a>\s*<a[^>]*href="pitstop-manage.html"[^>]*>.*GPG trading controls<\/a>/,
  );
  assert(!html.includes('src="pitstop-management-link.js"'));
  const script = await readFile(
    new URL("../../company-contribution-panel.js", import.meta.url),
    "utf8",
  );
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    for (const founder of [false, true]) {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      let fail = false,
        requests = 0;
      await page.route("https://fixture.test/**", (r) => {
        requests++;
        return r.fulfill(
          fail
            ? { status: 403, json: { error: "Contribution access required" } }
            : {
                json: {
                  founder,
                  companies: [
                    {
                      id: "A",
                      name: "Company A",
                      rate: "10",
                      accounts: false,
                      color: "#237766",
                      logo: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
                    },
                    { id: "B", name: "Company B", rate: null, accounts: false },
                    { id: "C", name: "Company C", rate: null, accounts: false },
                  ],
                  reports: [
                    {
                      id: "report-A",
                      companyId: "A",
                      month: "2026-10",
                      profit: "1000.00",
                      rate: "10",
                      contribution: "100.00",
                      status: "APPROVED",
                      evidence: "Statement A",
                      canVerify: false,
                    },
                    {
                      id: "report-B",
                      companyId: "B",
                      month: "2026-09",
                      profit: "0.00",
                      rate: "0",
                      contribution: "0.00",
                      status: "OPEN",
                      evidence: "Statement B",
                      canVerify: !founder,
                    },
                  ],
                },
              },
        );
      });
      await page.goto("https://fixture.test/page");
      await page.setContent(
        '<div id="companyContributions"><button id="refreshCompanyContributions">Open reports</button><div id="companyContributionContent"></div></div>',
      );
      await page.addScriptTag({ content: script });
      await page
        .getByRole("button", { name: "Load / refresh contribution reports" })
        .click();
      await page
        .getByText("Contribution reports loaded from the server.")
        .waitFor();
      assert.equal(await page.locator('.contrib-companies').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),1);
      await page.setViewportSize({width:1440,height:900});
      assert.equal(await page.locator('.contrib-companies').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),3);
      const boxes=await page.locator('.contrib-company').evaluateAll(es=>es.map(e=>{const b=e.getBoundingClientRect();return {y:b.y,height:b.height};}));
      assert.equal(boxes.length,3);assert(boxes.every(b=>Math.abs(b.y-boxes[0].y)<2&&Math.abs(b.height-boxes[0].height)<2));
      await page.setViewportSize({width:390,height:844});

      assert.equal(await page.locator(".contrib-company img").count(), 1);
      assert.equal(
        await page
          .locator(".contrib-company")
          .first()
          .evaluate((e) => getComputedStyle(e).borderTopColor),
        "rgb(35, 119, 102)",
      );

      assert.equal(
        await page
          .getByRole("button", { name: "Post contribution to Trust ledger" })
          .count(),
        founder ? 1 : 0,
      );
      assert.equal(
        await page.getByRole("button", { name: "Register company" }).count(),
        founder ? 1 : 0,
      );
      assert.equal(
        await page
          .getByRole("button", { name: "Verify profit", exact: true })
          .count(),
        founder ? 0 : 1,
      );
      await page.getByLabel("Company", { exact: true }).selectOption("B");
      assert.equal(
        await page.getByText("Statement reference: Statement A").count(),
        0,
      );
      await page.getByLabel("Report status").selectOption("APPROVED");
      assert(
        await page
          .getByRole("button", { name: "Download reports CSV" })
          .isDisabled(),
      );
      await page.getByRole("button", { name: "Clear filters" }).click();
      assert.equal(
        await page.getByText("Statement reference: Statement A").count(),
        1,
      );
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      fail = true;
      await page
        .getByRole("button", { name: "Load / refresh contribution reports" })
        .click();
      await page.getByText("Contribution access required").waitFor();
      assert.equal(
        await page.getByText("Statement reference: Statement A").count(),
        0,
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
