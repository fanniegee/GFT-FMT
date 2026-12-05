import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

test("Company-scoped communication selects the right recipient, preserves scope and disables unavailable offices", async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const html = (
      await readFile(
        new URL("../../office-communications.html", import.meta.url),
        "utf8",
      )
    )
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<link\b[^>]*>/gi, "");
    const source = await readFile(
      new URL("../../office-communications-client.js", import.meta.url),
      "utf8",
    );
    for (const hasOfficer of [true, false]) {
      const page = await browser.newPage({
          viewport: { width: 390, height: 844 },
        }),
        companyId = randomUUID(),
        staff = randomUUID(),
        id = randomUUID();
      let submitted = null;
      const inboxQueries = [];
      const actor = {
        name: "Trust Manager",
        office: "Companies Admin",
        key: "trust:CM",
        founder: false,
        central: false,
      };
      const ticket = {
        id,
        subject: "Company query",
        category: "OFFICE_QUERY",
        priority: "NORMAL",
        status: "OPEN",
        version: 1,
        current_target: "company:" + staff,
        target_label: "Company manager",
        creator: actor,
        mine: true,
        canManage: false,
        unread: false,
      };
      await page.route("https://fixture.test/**", async (r) => {
        const url = new URL(r.request().url());
        let result = { ok: true };
        if (url.pathname.endsWith("/me"))
          result = {
            ok: true,
            actor,
            destination: { label: "Founder & Trust Super Admin", issue: "" },
            unread: 0,
            canContactCompanies: true,
          };
        else if (url.pathname.endsWith("/company-recipients"))
          result = {
            ok: true,
            recipients: hasOfficer
              ? [
                  {
                    id: staff,
                    company_id: companyId,
                    line: "MANAGEMENT",
                    name: "Company Manager",
                    company_name: "Company A",
                  },
                ]
              : [],
          };
        else if (
          url.pathname.endsWith("/tickets") &&
          r.request().method() === "POST"
        ) {
          submitted = r.request().postDataJSON();
          result = { ok: true, id };
        } else if (url.pathname.endsWith("/tickets")) {
          inboxQueries.push(url.search);
          result = {
            ok: true,
            tickets: submitted ? [ticket] : [],
            nextOffset: null,
          };
        } else if (url.pathname.endsWith("/tickets/" + id))
          result = {
            ok: true,
            ticket,
            posts: [
              {
                actor,
                body: "Please review the company report.",
                reference: "Report reference",
                created_at: new Date().toISOString(),
              },
            ],
            routes: [
              {
                step: 0,
                to_label: "Company manager",
                reason: "Sent to company office",
                actor,
              },
            ],
            events: [],
            canManage: false,
            canEscalate: false,
            mine: true,
          };
        return r.fulfill({ json: result });
      });
      await page.goto(
        "https://fixture.test/office-communications.html?office=trust&company=" +
          companyId +
          "&line=MANAGEMENT",
      );
      await page.setContent(html);
      await page.addScriptTag({ content: source });
      await page
        .getByText("Office communications ready.", { exact: true })
        .waitFor();
      assert(
        inboxQueries.some(
          (q) =>
            q.includes("company=" + companyId) && q.includes("line=MANAGEMENT"),
        ),
      );
      if (hasOfficer) {
        assert.equal(
          await page.locator("#companyRecipient").inputValue(),
          staff,
        );
        await page.locator("#composeForm [name=subject]").fill("Company query");
        await page
          .locator("#composeForm [name=body]")
          .fill("Please review the company report.");
        await page.locator("#send").click();
        await page
          .getByText(
            "Case recorded and delivered to the selected office. Replies and escalation stay in this conversation.",
          )
          .waitFor();
        assert.equal(submitted.recipientId, staff);
        assert.equal(
          await page.locator("#companyRecipient").inputValue(),
          staff,
        );
        assert(page.url().includes("company=" + companyId));
        assert.match(await page.locator("#routes").textContent(), /^1\. /);
      } else {
        assert(await page.locator("#send").isDisabled());
        assert.match(
          await page.locator("#routingIssue").textContent(),
          /No active, accepted officer/,
        );
        assert.equal(submitted, null);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
