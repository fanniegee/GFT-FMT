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
      grid.className = "company-contact-grid";
      const layout = document.createElement("style");
      layout.textContent = "#company-direct-contacts .company-contact-grid{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1.5fr) minmax(0,.85fr) minmax(0,1.2fr);gap:22px;margin-top:18px}@media(max-width:1000px){#company-direct-contacts .company-contact-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:600px){#company-direct-contacts .company-contact-grid{grid-template-columns:minmax(0,1fr)}}";
      section.append(layout);
      const numbers = value => String(value || "").split(/[|,;\n]+|\s+(?=\+)/).map(v => v.trim()).filter(Boolean);
      const phoneEntries = (value, whatsapp) => numbers(value).map(text => {
        const digits = text.replace(/\D/g, "");
        return [text, /^\d{7,15}$/.test(digits) ? (whatsapp ? "https://wa.me/" + digits : "tel:" + (text.startsWith("+") ? "+" : "") + digits) : null];
      });
      let addressLink = null, addressLabel = "Visit us";
      if (s.address) {
        const address = s.address.trim();
        if (/^(?:https?:\/\/|(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|$))/i.test(address)) {
          try {
            const url = new URL(/^https?:\/\//i.test(address) ? address : "https://" + address);
            if (["https:", "http:"].includes(url.protocol)) { addressLink = url.href; addressLabel = "Website"; }
          } catch { /* Keep an invalid website as plain text. */ }
        } else addressLink = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(address);
      }
      for (const [label, entries] of [
        ["Phone", phoneEntries(s.phone, false)],
        ["Email", [...new Set(String(s.email || "").split(",").map(value => value.trim()).filter(Boolean))].map(email => [email, "mailto:" + email])],
        ["WhatsApp", phoneEntries(s.whatsapp, true)],
        [addressLabel, s.address ? [[s.address, addressLink]] : []],
        ["Opening hours", s.hours ? [[s.hours, null]] : []],
      ]) {
        if (!entries.length) continue;
        const item = document.createElement("div"), title = document.createElement("strong");
        title.textContent = label;
        title.style.cssText = "display:block;font-size:.8rem;margin-bottom:6px";
        item.append(title);
        for (const [value, href] of entries) {
          const el = document.createElement(href ? "a" : "span");
          el.textContent = value;
          el.style.cssText = "display:block;padding:5px 0;color:inherit;overflow-wrap:anywhere;white-space:pre-line";
          if (href) {
            el.style.color = "#065ac5";
            el.style.textDecoration = "underline";
            el.style.textUnderlineOffset = "3px";
            el.href = href;
            if (/^https?:/.test(href)) { el.target = "_blank"; el.rel = "noopener noreferrer"; }
            el.setAttribute("aria-label", label + ": " + value);
          }
          item.append(el);
        }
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
