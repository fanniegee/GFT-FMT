import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

test("Restricted email panel displays one pending address, no password input, saves metadata and clears on logout", async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    let authorised = false,
      savedBody;
    const data = {
      provider: "Fasthosts",
      webmail: "https://webmail.fasthosts.co.uk/",
      imapHost: "",
      imapPort: null,
      smtpHost: "",
      smtpPort: null,
      smtpSecurity: "UNCONFIRMED",
      credentialLocation: "",
      mailboxes: { admin: "PLANNED" },
    };
    await page.route("https://fixture.test/**", (r) => {
      if (r.request().method() === "POST") {
        savedBody = r.request().postDataJSON();
        return r.fulfill({ json: { ok: true, version: 1 } });
      }
      return r.fulfill(
        authorised
          ? {
              json: {
                ok: true,
                version: 0,
                data,
                domain: "guvazafamilytrust.com",
                username: "gpgadmin",
              },
            }
          : { status: 403, json: { error: "Not authorised" } },
      );
    });
    await page.goto("https://fixture.test/admin.html");
    await page.setContent(
      '<div class="sidebar"><a href="pitstop-manage.html">GPG controls</a></div><div id="gpgEmailDashboardCard" hidden><button id="openGpgEmailSetup">Open email guide</button></div><div id="gpgEmailSetup" hidden></div>',
    );
    await page.addScriptTag({
      content: await readFile(
        new URL("../../gpg-email-setup-client.js", import.meta.url),
        "utf8",
      ),
    });
    await page.waitForTimeout(250);
    assert(await page.locator("#gpgEmailSetup").isHidden());
    assert.equal(await page.locator("#gpgEmailMenu").count(), 0);
    authorised = true;
    await page.evaluate(() => window.refreshGpgEmailSetup());
    await page
      .getByRole("heading", { name: "GPG email · Setup and credentials guide" })
      .waitFor();
    assert.equal(await page.locator("input[type=password]").count(), 0);
    assert.equal(await page.locator("#gpgEmailMenu").count(), 0);
    assert(await page.locator("#gpgEmailDashboardCard").isVisible());
    assert.equal(await page.locator("#gpgEmailSetup select").count(), 2);
    await page
      .locator("input[name=credentialLocation]")
      .fill("Office password manager / GPG");
    await page.getByRole("button", { name: "Save connection details" }).click();
    await page
      .getByText(
        "Connection details saved. Provider mailbox creation and connectivity are separate steps.",
      )
      .waitFor();
    assert.deepEqual(Object.keys(savedBody.data.mailboxes), ["admin"]);
    assert.equal(
      savedBody.data.credentialLocation,
      "Office password manager / GPG",
    );
    assert(!JSON.stringify(savedBody).includes("password:"));
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.evaluate(() => window.clearGpgEmailSetup());
    assert(await page.locator("#gpgEmailSetup").isHidden());
    assert.equal(await page.locator("#gpgEmailMenu").count(), 0);
  } finally {
    await browser.close();
  }
});
