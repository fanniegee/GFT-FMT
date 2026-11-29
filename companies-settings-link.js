(() => {
  const field = document.getElementById("setPhone");
  if (!field) return;
  const contact = field.closest(".card");
  if (!contact) return;
  contact.id = "trustContactSettings";
  const grid = field.parentElement.parentElement,
    social = grid.children[1];
  grid.style.gridTemplateColumns = "1fr";
  contact.querySelector(".title-main").textContent = "Trust contact details";
  if (social) {
    social.id = "trustSocialSettings";
    social.classList.add("card");
    social.style.cssText =
      "background:#1e293b;padding:20px;border-radius:14px;border:1px solid var(--border);border-left:4px solid #10b981;min-width:0";
    social.querySelector("h3").style.fontSize = "16px";
    contact.after(social);
  }
  const card = document.createElement("div");
  card.className = "card";
  card.id = "companySiteSettingsCard";
  card.style.cssText = "border-left:4px solid #f5a623;min-width:0";
  const title = document.createElement("h2");
  title.textContent = "Companies settings";
  const p = document.createElement("p");
  p.textContent =
    "One place for every company’s branding, banners, welcome slides, services, gallery and public contacts.";
  const a = document.createElement("a");
  a.href = "companies-settings.html";
  a.textContent = "Open Companies settings →";
  a.style.cssText =
    "display:inline-block;padding:12px 18px;background:#f5a623;color:#111;border-radius:10px;font-weight:800";
  card.append(title, p, a);
  (social || contact).after(card);
  const row = document.createElement("div");
  row.id = "companyContactSettingsRow";
  row.style.cssText =
    "grid-column:1/-1;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:16px;align-items:stretch";
  contact.before(row);
  row.append(contact);
  if (social) row.append(social);
  row.append(card);
  const style = document.createElement("style");
  style.textContent =
    "#trustContactSettings input,#trustSocialSettings input{min-width:0;width:100%}#trustContactSettings>div>div,#trustSocialSettings>div{min-width:0}";
  document.head.append(style);
  if (location.hash === "#company-site-settings")
    window.addEventListener("load", () => {
      if (typeof showSec === "function") showSec("siteSettings");
      card.scrollIntoView({ block: "center" });
    });
})();
