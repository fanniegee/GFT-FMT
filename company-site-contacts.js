(() => {
  const assigned = document.currentScript?.dataset.company;
  const id = assigned || new URLSearchParams(location.search).get("id");
  if (!id) return;
  fetch("/api/public/company-sites/" + encodeURIComponent(id), {
    cache: "no-store",
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((v) => {
      if (!v?.ok) return;
      if (assigned && v.identity) {
        const heading = document.querySelector(".pit-heading");
        if (heading) {
          const image = heading.querySelector("img"),
            title = heading.querySelector("h1");
          if (image && v.identity.logo) image.src = v.identity.logo;
          if (title && v.identity.name) title.textContent = v.identity.name;
        }
      }
      const s = v.settings;
      if (![s.phone, s.email, s.whatsapp, s.address, s.hours].some(Boolean))
        return;
      const welcome = document.querySelector(".welcome-card");
      if (!welcome) return;
      const section = document.createElement("section");
      section.className = "content pitstop";
      const card = document.createElement("div");
      card.className = "pit-card";
      const h = document.createElement("h2");
      h.textContent = "Contact this company";
      card.append(h);
      for (const [value, href] of [
        [s.phone, s.phone ? "tel:" + s.phone.replace(/[^+0-9]/g, "") : null],
        [s.email, s.email ? "mailto:" + s.email : null],
        [
          s.whatsapp ? "WhatsApp" : null,
          s.whatsapp ? "https://wa.me/" + s.whatsapp.replace(/\D/g, "") : null,
        ],
        [s.address, null],
        [s.hours, null],
      ]) {
        if (!value) continue;
        const p = document.createElement("p"),
          el = document.createElement(href ? "a" : "span");
        el.textContent = value;
        if (href) el.href = href;
        p.append(el);
        card.append(p);
      }
      section.append(card);
      welcome.parentElement.after(section);
    })
    .catch(() => {});
})();
