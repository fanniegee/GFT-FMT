(() => {
  const anchor =
    document.getElementById("accountsGrid") ||
    document.getElementById("companiesOverviewRow") ||
    document.getElementById("companyContributions") ||
    document.querySelector("main");
  if (!anchor) return;
  const card = document.createElement("div");
  card.className = "card";
  card.style.cssText =
    "margin:16px 0;padding:22px;border-left:4px solid #237766";
  const title = document.createElement("h2");
  title.textContent = "Company Employment";
  const p = document.createElement("p");
  p.textContent =
    "Permanent employee records, company employment changes and the reporting channel through central Companies Management, Trust Admin and Founder.";
  const a = document.createElement("a");
  a.href = "company-employment.html";
  a.textContent = "Open employment register →";
  const status = document.createElement("p");
  card.append(title, p, a, status);
  if (anchor.id === "companiesOverviewRow") anchor.prepend(card);
  else if (anchor.id === "accountsGrid") anchor.append(card);
  else anchor.before(card);
  fetch("/api/company-employment/me", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((v) => {
      if (v?.ok && v.pending)
        status.textContent =
          v.pending +
          " employment acknowledgement" +
          (v.pending === 1 ? "" : "s") +
          " awaiting your review.";
    })
    .catch(() => {});
})();
