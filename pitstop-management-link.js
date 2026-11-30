// The link does not confer authority; every management API checks the session.
(() => {
  const overview = document.getElementById("accountsGrid");
  const anchor =
    overview ||
    document.getElementById("companyContributions") ||
    document.querySelector("main") ||
    document.querySelector(".content");
  if (!anchor) return;
  const card = document.createElement("div");
  card.className = "card";
  card.style.cssText =
    "margin:16px 0;padding:20px;border-left:4px solid #f28a18;background:#262626;color:#fff;border-radius:14px;display:block;text-decoration:none";
  const title = document.createElement("h2");
  title.textContent = "Guvaza Pitstop Grill";
  const text = document.createElement("p");
  text.textContent =
    "Products, delivery orders, stay and catering enquiries. Public website content is managed in Companies settings.";
  const link = document.createElement("a");
  link.href = "pitstop-manage.html";
  link.textContent = "Open company management";
  link.style.cssText = "display:inline-block;margin-bottom:16px;padding:10px 16px;background:#f28a18;color:#111;border-radius:9px;font-weight:800;text-decoration:none";
  card.append(link, title, text);
  const employment = overview?.querySelector('a[href="company-employment.html"]')?.closest(".card");
  if (employment) employment.after(card); else anchor.append(card);
})();
