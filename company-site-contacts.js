(() => {
  "use strict";
  const assigned = document.currentScript?.dataset.company;
  const id = assigned || new URLSearchParams(location.search).get("id");
  if (!id) return;
  fetch("/api/public/company-sites/" + encodeURIComponent(id), { cache: "no-store" })
    .then((r) => r.ok ? r.json() : null)
    .then((v) => {
      if (!v?.ok || document.getElementById("company-direct-contacts")) return;
      if (assigned && v.identity) {
        const heading = document.querySelector(".pit-heading");
        if (heading) {
          const image = heading.querySelector("img"), title = heading.querySelector("h1");
          if (image && v.identity.logo) image.src = v.identity.logo;
          if (title && v.identity.name) title.textContent = v.identity.name;
        }
      }
      const s = v.settings || {};
      const section = document.createElement("section");
      section.id = "company-direct-contacts";
      section.setAttribute("aria-labelledby", "company-contact-title");
      section.style.cssText = "box-sizing:border-box;width:calc(100% - 32px);max-width:1160px;margin:24px auto;padding:24px;border:1px solid #d5dce3;border-left:5px solid #ad681b;border-radius:18px;background:#fff;color:#172434;box-shadow:0 6px 24px #00000008";
      if (/^#[a-f0-9]{6}$/i.test(v.identity?.color || "")) section.style.borderLeftColor = v.identity.color;
      if (id === "2") {
        section.style.borderLeft = "1px solid #d5dce3";
        section.style.borderTop = "3px solid #f28a18";
      }
      const h = document.createElement("h2");
      h.id = "company-contact-title";
      h.textContent = (v.identity?.name || "Company") + " · Direct contacts";
      h.style.cssText = "margin:0 0 10px;font-size:1.2rem;overflow-wrap:anywhere";
      section.append(h);
      const grid = document.createElement("div");
      grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:18px;margin-top:18px";
      for (const [label, value, href] of [
        ["Phone", s.phone, s.phone ? "tel:" + s.phone.replace(/[^+0-9]/g, "") : null],
        ["Email", s.email, s.email ? "mailto:" + s.email : null],
        ["WhatsApp", s.whatsapp, s.whatsapp ? "https://wa.me/" + s.whatsapp.replace(/\D/g, "") : null],
        ["Visit us", s.address, null],
        ["Opening hours", s.hours, null],
      ]) {
        if (!value) continue;
        const item = document.createElement("div"), title = document.createElement("strong"), el = document.createElement(href ? "a" : "span");
        title.textContent = label;
        title.style.cssText = "display:block;font-size:.8rem;margin-bottom:6px";
        el.textContent = value;
        el.style.cssText = "color:inherit;overflow-wrap:anywhere;white-space:pre-line";
        if (href) el.href = href;
        item.append(title, el);
        grid.append(item);
      }
      if (grid.childElementCount) section.append(grid);
      else {
        const empty = document.createElement("p");
        empty.textContent = "Direct company contact details have not been published yet.";
        section.append(empty);
      }
      const header = document.querySelector(".company-header");
      const main = document.querySelector("main");
      if (header) header.after(section);
      else if (main) main.prepend(section);
    })
    .catch(() => {});
})();
