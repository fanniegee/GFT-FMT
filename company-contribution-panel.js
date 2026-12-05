(() => {
  "use strict";
  const panel = document.getElementById("companyContributions");
  if (!panel) return;
  const content = document.getElementById("companyContributionContent");
  const refresh = document.getElementById("refreshCompanyContributions");
  refresh.textContent = "Load / refresh contribution reports";
  const node = (tag, text) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const style = node("style");
  style.textContent =
    "#companyContributions .contrib-guide{padding:18px;background:linear-gradient(120deg,#102c37,#173e43);border-radius:12px;color:#ecfeff;margin:16px 0;line-height:1.7}#companyContributions .contrib-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:14px;margin:16px 0}#companyContributions .contrib-box{padding:18px;background:#0f172a;color:#f8fafc;border:1px solid #475569;border-radius:12px;overflow-wrap:anywhere}#companyContributions .contrib-box h3{margin:0 0 10px}#companyContributions label{display:grid;gap:6px}#companyContributions input,#companyContributions select{width:100%;min-width:0;box-sizing:border-box}#companyContributions .contrib-actions{display:flex;flex-wrap:wrap;gap:10px;margin:12px 0}#companyContributions .contrib-status{padding:7px 11px;border:1px solid #64748b;border-radius:8px;display:inline-block;font-weight:700}#companyContributions .contrib-report{border-top:1px solid #475569;margin-top:18px;padding-top:18px}#companyContributions .contrib-error{color:#fda4af}";
  style.textContent += "#companyContributions .contrib-companies{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px;align-items:stretch;margin:18px 0}#companyContributions .contrib-companies>.contrib-company{min-width:0;margin:0;overflow-wrap:anywhere}@media(max-width:1100px){#companyContributions .contrib-companies{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:650px){#companyContributions .contrib-companies{grid-template-columns:minmax(0,1fr)}}";
  panel.prepend(style);
  const guide = node("div");
  guide.className = "contrib-guide";
  guide.textContent =
    "Company profit reports → independent Trust Audit → company Accounts approval → Founder ledger posting. Approval and ledger posting are separate steps; a posted ledger entry does not confirm external bank settlement. Website content and trading controls are managed separately.";
  refresh.before(guide);
  const message = node("p");
  message.setAttribute("role", "status");
  refresh.after(message);
  let snapshot,
    loading = false;
  const filters = { company: "", month: "", status: "" };
  const statusNames = {
    OPEN: "Awaiting Trust Audit",
    AUDIT_VERIFIED: "Awaiting Accounts approval",
    APPROVED: "Awaiting Founder posting",
    EXECUTED: "Posted to Trust ledger",
    REJECTED: "Rejected by Audit",
  };
  async function request(path, body) {
    const r = await fetch("/api/admin/company-contributions" + path, {
      cache: "no-store",
      ...(body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(data.error || "Company contributions unavailable.");
    return data;
  }
  function button(parent, label, fn) {
    const b = node("button", label);
    b.type = "button";
    b.onclick = async () => {
      b.disabled = true;
      try {
        message.textContent = "";
        message.className = "";
        await fn();
      } catch (e) {
        message.textContent = e.message;
        message.className = "contrib-error";
      } finally {
        b.disabled = false;
      }
    };
    parent.append(b);
    return b;
  }
  async function decide(report, action) {
    const reason = prompt(
      "Reason and supporting reference (at least 5 characters):",
    )?.trim();
    if (!reason) return;
    await request("/reports/" + encodeURIComponent(report.id) + "/" + action, {
      reason,
    });
    await load();
  }
  function visible() {
    const ctx = window.GFT_COMPANY_OFFICE_CONTEXT;
    return snapshot.companies.filter(
      (c) =>
        (!ctx || c.id === ctx.companyId) &&
        (!filters.company || c.id === filters.company),
    );
  }
  function reportsFor(companies) {
    const ids = new Set(companies.map((c) => c.id));
    return snapshot.reports.filter(
      (r) =>
        ids.has(r.companyId) &&
        (!filters.month || r.month === filters.month) &&
        (!filters.status || r.status === filters.status),
    );
  }
  function exportReports(rows) {
    const names = new Map(snapshot.companies.map((c) => [c.id, c.name]));
    const cell = (value) =>
      '"' +
      String(value ?? "")
        .replace(/^[=+@-]/, "'$&")
        .replace(/"/g, '""') +
      '"';
    const csv = [
      [
        "Company",
        "Month",
        "Net profit USD",
        "Rate %",
        "Contribution USD",
        "Status",
        "Statement reference",
      ],
      ...rows.map((r) => [
        names.get(r.companyId),
        r.month,
        r.profit,
        r.rate,
        r.contribution,
        statusNames[r.status] || r.status,
        r.evidence,
      ]),
    ]
      .map((row) => row.map(cell).join(","))
      .join("\r\n");
    const url = URL.createObjectURL(
      new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = node("a");
    a.href = url;
    a.download = "company-contributions.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function render() {
    content.replaceChildren();
    const controls = node("div");
    controls.className = "contrib-grid";
    const options = [
      [
        "company",
        "Company",
        [
          ["", "All accessible companies"],
          ...snapshot.companies
            .filter(
              (c) =>
                !window.GFT_COMPANY_OFFICE_CONTEXT ||
                c.id === window.GFT_COMPANY_OFFICE_CONTEXT.companyId,
            )
            .map((c) => [c.id, c.name]),
        ],
      ],
      [
        "status",
        "Report status",
        [["", "All statuses"], ...Object.entries(statusNames)],
      ],
    ];
    for (const [key, title, choices] of options) {
      const label = node("label", title),
        select = node("select");
      select.setAttribute("aria-label", title);
      for (const [value, text] of choices) select.add(new Option(text, value));
      select.value = filters[key];
      select.onchange = () => {
        filters[key] = select.value;
        render();
      };
      label.append(select);
      controls.append(label);
    }
    const monthLabel = node("label", "Reporting month"),
      month = node("input");
    month.type = "month";
    month.value = filters.month;
    month.setAttribute("aria-label", "Reporting month");
    month.onchange = () => {
      filters.month = month.value;
      render();
    };
    monthLabel.append(month);
    controls.append(monthLabel);
    content.append(controls);
    const companies = visible(),
      reports = reportsFor(companies),
      summary = node("div");
    summary.className = "contrib-grid";
    for (const [title, value] of [
      ["Reports in view", reports.length],
      [
        "Awaiting Trust Audit",
        reports.filter((r) => r.status === "OPEN").length,
      ],
      [
        "Awaiting Accounts approval",
        reports.filter((r) => r.status === "AUDIT_VERIFIED").length,
      ],
      [
        "Awaiting Founder posting",
        reports.filter((r) => r.status === "APPROVED").length,
      ],
    ]) {
      const box = node("div");
      box.className = "contrib-box";
      box.append(node("strong", title), node("p", String(value)));
      summary.append(box);
    }
    content.append(summary);
    content.append(
      node(
        "p",
        "Showing accessible reports from the latest 100 records. Filters and CSV export apply to these loaded records.",
      ),
    );
    const actions = node("div");
    actions.className = "contrib-actions";
    button(actions, "Clear filters", () => {
      Object.assign(filters, { company: "", month: "", status: "" });
      render();
    });
    const exportButton = button(actions, "Download reports CSV", () =>
      exportReports(reports),
    );
    exportButton.disabled = !reports.length;
    if (snapshot.founder)
      button(actions, "Register company", async () => {
        const name = prompt("Registered company name:")?.trim();
        if (!name) return;
        const systemId = prompt("Company identifier (GFT-CO-…):")?.trim();
        if (!systemId) return;
        await request("/companies", { name, systemId });
        await load();
      });
    content.append(actions);
    if (!companies.length)
      content.append(
        node("p", "No accessible company records match this view."),
      );
    const companyGrid = node("div");
    companyGrid.className = "contrib-companies";
    content.append(companyGrid);
    for (const company of companies) {
      const card = node("section");
      card.className = "contrib-box contrib-company";
      card.style.marginTop = "0";
      const color = /^#[a-f0-9]{6}$/i.test(company.color || "")
        ? company.color
        : "#64748b";
      card.style.borderTop = "4px solid " + color;
      card.style.background =
        "linear-gradient(130deg," + color + "22,transparent 70%),#0f172a";
      const brand = node("div");
      brand.style.cssText =
        "display:flex;align-items:center;gap:16px;margin-bottom:16px;min-width:0";
      let logoSource = null;
      const logo = company.logo;
      if (typeof logo === "string" && !/[<>"'\r\n]/.test(logo)) {
        if (
          (/^(?:\.?\/)?assets\/[a-z0-9_./ %()-]+$/i.test(logo) &&
            !logo.includes("..")) ||
          /^\/api\/(?:company-site-images|pitstop\/images)\/[a-f0-9-]{36}$/i.test(
            logo,
          ) ||
          /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo)
        )
          logoSource = logo;
        else {
          try {
            const url = new URL(logo);
            if (url.protocol === "https:") logoSource = url.href;
          } catch {}
        }
      }
      if (logoSource) {
        const image = node("img");
        image.src = logoSource;
        image.alt = company.name + " logo";
        image.style.cssText =
          "width:64px;height:64px;object-fit:cover;border-radius:12px;background:#fff;flex:0 0 64px";
        image.onerror = () => image.remove();
        brand.append(image);
      }
      const heading = node("h3", company.name);
      heading.style.cssText = "margin:0;min-width:0;overflow-wrap:anywhere";
      brand.append(heading);
      card.append(brand);
      card.append(
        node(
          "p",
          company.rate == null
            ? "Contribution percentage not assigned by Founder."
            : company.rate + "% of monthly net profit",
        ),
      );
      const buttons = node("div");
      buttons.className = "contrib-actions";
      if (snapshot.founder)
        button(buttons, "Configure contribution", async () => {
          const rate = prompt(
            "Designated percentage of monthly net profit:",
            company.rate ?? "",
          )?.trim();
          if (!rate) return;
          const accountsId = prompt(
            "Trust Admin ID for company Accounts:",
            company.accountsId ?? "",
          )?.trim();
          if (!accountsId) return;
          await request(
            "/companies/" + encodeURIComponent(company.id) + "/settings",
            { rate, accountsId },
          );
          await load();
        });
      if (company.accounts && company.rate != null)
        button(buttons, "Submit monthly profit", async () => {
          const month = prompt("Completed reporting month (YYYY-MM):")?.trim();
          if (!month) return;
          const profit = prompt("Net profit or loss in USD:")?.trim();
          if (!profit) return;
          const evidence = prompt(
            "Financial statement reference for Trust Audit:",
          )?.trim();
          if (!evidence) return;
          await request(
            "/companies/" + encodeURIComponent(company.id) + "/reports",
            { month, profit, evidence },
          );
          await load();
        });
      card.append(buttons);
      const rows = reports.filter((r) => r.companyId === company.id);
      if (!rows.length)
        card.append(
          node(
            "p",
            "No contribution reports match this view. No income or payments are assumed.",
          ),
        );
      for (const report of rows) {
        const article = node("article");
        article.className = "contrib-report";
        article.append(node("h4", "Reporting month: " + report.month));
        const badge = node("span", statusNames[report.status] || report.status);
        badge.className = "contrib-status";
        article.append(badge);
        const facts = node("div");
        facts.className = "contrib-grid";
        for (const [title, value] of [
          ["Net profit / loss", "USD " + report.profit],
          ["Designated share", report.rate + "%"],
          ["Contribution", "USD " + report.contribution],
        ]) {
          const fact = node("div");
          fact.append(node("strong", title), node("p", value));
          facts.append(fact);
        }
        article.append(
          facts,
          node("p", "Statement reference: " + report.evidence),
          node("small", "Report ID: " + report.id),
        );
        const rowActions = node("div");
        rowActions.className = "contrib-actions";
        if (report.canVerify && !company.accounts) {
          button(rowActions, "Verify profit", () => decide(report, "verify"));
          button(rowActions, "Reject report", () => decide(report, "reject"));
        }
        if (company.accounts && report.status === "AUDIT_VERIFIED")
          button(rowActions, "Approve contribution", () =>
            decide(report, "approve"),
          );
        if (snapshot.founder && report.status === "APPROVED")
          button(rowActions, "Post contribution to Trust ledger", () =>
            decide(report, "post"),
          );
        article.append(rowActions);
        card.append(article);
      }
      companyGrid.append(card);
    }
  }
  async function load() {
    if (loading) return;
    loading = true;
    refresh.disabled = true;
    message.className = "";
    message.textContent = "Loading contribution reports…";
    try {
      snapshot = await request("");
      render();
      message.textContent = "Contribution reports loaded from the server.";
    } catch (e) {
      content.replaceChildren();
      message.textContent = e.message;
      message.className = "contrib-error";
    } finally {
      loading = false;
      refresh.disabled = false;
    }
  }
  refresh.onclick = load;
  window.loadCompanyContributions = load;
})();
