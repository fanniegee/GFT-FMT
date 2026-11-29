// The link does not confer authority; every management API checks the session.
(() => {
  const anchor =
    document.getElementById("companyContributions") ||
    document.querySelector("main") ||
    document.querySelector(".content");
  if (!anchor) return;
  const card = document.createElement("div");
  card.className = "card";
  card.style.cssText =
    "margin:16px 0;padding:20px;border-left:4px solid #f28a18;background:#262626;color:#fff;border-radius:14px";
  const title = document.createElement("h2");
  title.textContent = "Guvaza Pitstop Grill";
  const text = document.createElement("p");
  text.textContent =
    "Products, delivery orders, stay and catering enquiries. Public website content is managed in Companies settings.";
  const link = document.createElement("a");
  link.href = "pitstop-manage.html";
  link.textContent = "Open company management →";
  link.style.color = "#ffd19b";
  card.append(title, text, link);
  anchor.append(card);
})();
