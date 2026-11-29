(() => {
  const anchor = document.getElementById("accountsGrid") || document.getElementById("companyContributions");
  if (!anchor) return;
  const card = document.createElement("div");
  card.className = "card";
  card.style.cssText =
    "margin:16px 0;padding:22px;border-left:4px solid #c28b40";
  const title = document.createElement("h2");
  title.textContent = "Company Offices";
  const text = document.createElement("p");
  text.textContent =
    "Oversee the three company offices, their central office invitations, assignments, records and payment authorisations.";
  const link = document.createElement("a");
  link.href = "company-office.html";
  link.textContent = "Open company offices →";
  card.append(title, text, link);
  if(anchor.id==="accountsGrid")anchor.append(card);else anchor.before(card);
})();
