(() => {
  "use strict";
  const offices = {
    "Companies Admin": {
      line: "MANAGEMENT",
      grant: "companies:manage",
      title: "Company Management",
      purpose:
        "Oversee company operations, company managers, employment records and assigned work.",
      records:
        "Operational reports, customers, suppliers, purchases, assets and staffing plans",
      officer: "company managers",
      guide:
        "Invite the manager for the selected company, assign tasks and review submissions. Company managers employ their own staff through their company workspace. Use the employment register for formal appointments; general employee invitations do not replace employment records.",
    },
    Accountant: {
      line: "ACCOUNTING",
      grant: "bookkeeping:manage",
      title: "Company Accounting",
      purpose:
        "Review company accounting records, reconciliations, month-close work and contribution reports.",
      records:
        "Invoices, expenses, receipts, balanced journals, reconciliations and month close",
      officer: "company accountants",
      guide:
        "Invite company accountants and review their submitted source-backed records. Reviewed journals feed the office trial balance. Contribution percentages remain Founder-controlled; independent Trust Audit and company Accounts approval remain required. Reviewed journals do not create wallet funds.",
    },
    "Finance Admin": {
      line: "FINANCE",
      grant: "finances:manage",
      title: "Company Finance",
      purpose:
        "Review company budgets, cash forecasts, funding reports and payment requests.",
      records: "Budgets, cash forecasts, funding reports and payment reviews",
      officer: "company finance officers",
      guide:
        "Invite company finance officers, assign finance work and review their submissions. Finance review forwards eligible payment requests for Founder authorisation. Authorisation, ledger execution and confirmed settlement are separate; this office cannot mark an unpaid request as settled.",
    },
  };
  window.centralCompanyOffice = (admin) => {
    const office = offices[admin?.role];
    return office &&
      Array.isArray(admin.deployment?.permissions) &&
      admin.deployment.permissions.includes(office.grant) &&
      !admin.companyOffice
      ? office
      : null;
  };
  const node = (tag, text) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    return e;
  };
  let epoch = 0;
  window.clearCentralCompanyPanel = () => {
    epoch++;
    document.getElementById("centralCompanyContent")?.replaceChildren();
  };
  window.loadCentralCompanyPanel = async (admin) => {
    const content = document.getElementById("centralCompanyContent");
    if (!content) return;
    const call = ++epoch,
      office = window.centralCompanyOffice(admin);
    content.textContent = "Loading your company workspace…";
    if (!office) {
      content.textContent =
        "The matching central office role and its deployed management permission are required.";
      return;
    }
    try {
      const [response, catalogue] = await Promise.all([
        fetch("/api/company-offices/me", { cache: "no-store" }),
        fetch("/api/config/public", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);
      const data = await response.json();
      if (!response.ok)
        throw Error(data.error || "Company offices unavailable.");
      if (
        !data.actor?.central ||
        data.actor.founder ||
        !data.actor.lines?.includes(office.line)
      )
        throw Error("Sign in to the matching central Trust office.");
      if (call !== epoch) return;
      content.replaceChildren();
      content.append(node("h2", office.title), node("p", office.purpose));
      const manual = node("details");
      manual.open = true;
      manual.append(
        node("summary", "How this office works with the companies"),
        node("p", office.guide),
        node(
          "p",
          "Each shortcut opens the existing company workspace in your own office line. Your session and server permissions still control invitations, record review and access. Use Office communications to send queries to Trust Super Admin and Founder.",
        ),
      );
      content.append(manual);
      const toolbar = node("div");
      toolbar.style.cssText =
        "display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin:18px 0";
      const label = node("label", "Find a company"),
        search = node("input");
      search.type = "search";
      search.setAttribute("aria-label", "Find a company");
      search.placeholder = "Company name or ID";
      label.append(search);
      const refresh = node("button", "Refresh companies");
      refresh.type = "button";
      refresh.onclick = () => window.loadCentralCompanyPanel(admin);
      toolbar.append(label, refresh);
      content.append(toolbar);
      const tools = node("p");
      const link = (parent, title, url) => {
        const a = node("a", title);
        a.href = url;
        a.style.cssText =
          "display:inline-block;margin:6px 14px 6px 0;color:#93c5fd;text-decoration:underline";
        parent.append(a);
        return a;
      };
      link(
        tools,
        "Office communications",
        "office-communications.html?office=trust",
      );
      if (office.line === "MANAGEMENT") {
        link(tools, "Company employment register", "company-employment.html");
        const website = link(
          tools,
          "Company website settings",
          "#companies-settings",
        );
        website.onclick = (e) => {
          e.preventDefault();
          window.showSec("companies");
        };
      }
      content.append(tools);
      const count = node("p");
      count.setAttribute("role", "status");
      const grid = node("div");
      grid.style.cssText =
        "display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:18px;margin:18px 0";
      content.append(count, grid);
      const brands = new Map(
        (catalogue?.config?.companies || []).map((c) => [String(c.id), c]),
      );
      function paint() {
        grid.replaceChildren();
        const term = search.value.trim().toLowerCase();
        const companies = data.companies.filter((c) => {
          const b = brands.get(String(c.public_id));
          return [c.name, b?.name, c.system_id, c.public_id]
            .join(" ")
            .toLowerCase()
            .includes(term);
        });
        count.textContent =
          companies.length +
          " of " +
          data.companies.length +
          " accessible companies";
        if (!companies.length) {
          grid.append(node("p", "No companies match this search."));
          return;
        }
        for (const company of companies) {
          const brand = brands.get(String(company.public_id)),
            name = brand?.name || company.name,
            color = /^#[a-f0-9]{6}$/i.test(brand?.color || "")
              ? brand.color
              : "#64748b";
          const card = node("article");
          card.className = "card";
          card.dataset.company = company.company_id;
          card.style.cssText =
            "min-width:0;margin:0;border-left:1px solid var(--border,#334155);border-top:4px solid " +
            color +
            ";overflow-wrap:anywhere;background:linear-gradient(135deg," +
            color +
            "18,transparent),var(--card,#1e293b)";
          let src = null;
          const logo = brand?.logo;
          if (typeof logo === "string" && !/[<>"'\r\n]/.test(logo)) {
            if (
              (/^assets\/[a-z0-9_./ %()-]+$/i.test(logo) &&
                !logo.includes("..")) ||
              /^\/api\/company-site-images\/[a-f0-9-]{36}$/i.test(logo) ||
              /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(
                logo,
              )
            )
              src = logo;
            else {
              try {
                if (new URL(logo).protocol === "https:") src = logo;
              } catch {}
            }
          }
          if (src) {
            const img = node("img");
            img.src = src;
            img.alt = name + " logo";
            img.style.cssText =
              "width:64px;height:64px;object-fit:cover;border-radius:12px;background:white";
            img.onerror = () => img.remove();
            card.append(img);
          }
          card.append(
            node("h3", name),
            node(
              "p",
              company.system_id || "Company identity awaiting assignment",
            ),
            node("p", office.records),
          );
          const base =
            "company-office.html?company=" +
            encodeURIComponent(company.company_id) +
            "&line=" +
            office.line;
          link(card, "Open " + office.title.toLowerCase(), base);
          link(card, "Invite / manage " + office.officer, base + "#team");
          link(card, "Tasks & submissions", base + "#tasks");
          link(card, "Review office records", base + "#records");
          link(card, "Audit history", base + "#trail");
          link(
            card,
            "Company office conversations",
            "office-communications.html?office=trust&company=" +
              encodeURIComponent(company.company_id) +
              "&line=" +
              office.line,
          );
          if (office.line === "MANAGEMENT")
            link(
              card,
              "Employment records",
              "company-employment.html?company=" +
                encodeURIComponent(company.company_id),
            );
          else
            link(
              card,
              office.line === "ACCOUNTING"
                ? "Ledger & trial balance"
                : "Recorded wallet balances",
              base + "#ledgerPanel",
            );
          if (office.line === "ACCOUNTING")
            link(card, "Monthly contribution reports", base + "#contributions");
          grid.append(card);
        }
      }
      search.oninput = paint;
      paint();
    } catch (e) {
      if (call === epoch) {
        content.textContent = e.message || "Company offices unavailable.";
      }
    }
  };
})();
