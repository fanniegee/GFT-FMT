(() => {
  "use strict";
  const $ = (id) => document.getElementById(id),
    form = $("siteForm"),
    node = (tag, text) => {
      const el = document.createElement(tag);
      if (text !== undefined) el.textContent = text;
      return el;
    };
  let current,
    loading = false,
    uploads = 0,
    savingContacts = false;
  const msg = (value, error = false) => {
    $("status").textContent = value;
    $("status").classList.toggle("error", error);
    const feedback = $("saveStatus");
    if (feedback) {
      feedback.textContent = value;
      feedback.classList.toggle("error", error);
    }
  };
  async function api(path = "", body) {
    const r = await fetch("/api/company-sites" + path, {
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {},
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
    const v = await r.json();
    if (!r.ok || !v.ok) {
      if ([401, 403].includes(r.status)) form.hidden = true;
      throw Error(v.error || "Unable to load company website settings.");
    }
    return v;
  }
  async function act(fn) {
    try {
      await fn();
    } catch (e) {
      msg(e.message, true);
    }
  }
  async function performUpload(file) {
    const id = $("companySelect").value,
      body = new FormData();
    body.append("image", file);
    msg("Uploading and preparing your image…");
    const r = await fetch(
        "/api/company-sites/" + encodeURIComponent(id) + "/images",
        { method: "POST", body },
      ),
      v = await r.json();
    if (!r.ok || !v.ok) throw Error(v.error || "Image upload failed.");
    if (id !== $("companySelect").value)
      throw Error("Return to the original company before uploading.");
    msg("Image uploaded. Save the company settings to publish it.");
    return v.url;
  }
  async function upload(file) {
    uploads++;
    $("save").disabled = true;
    $("companySelect").disabled = true;
    try {
      return await performUpload(file);
    } finally {
      uploads--;
      $("save").disabled = uploads > 0;
      $("companySelect").disabled = uploads > 0;
    }
  }
  function field(parent, key, title, value, multiline = false) {
    const label = node("label", title),
      input = node(multiline ? "textarea" : "input");
    input.dataset.key = key;
    input.value = value || "";
    label.append(input);
    parent.append(label);
    return input;
  }
  function editor(kind, value = {}) {
    const box = node("article");
    box.className = "record";
    if (kind === "offer") {
      field(box, "title", "Service title", value.title);
      field(box, "text", "Service details", value.text, true);
    } else {
      if (kind === "media") {
        const label = node("label", "Media type"),
          select = node("select");
        select.dataset.key = "type";
        select.add(new Option("Image", "image"));
        select.add(new Option("Video", "video"));
        select.value = value.type || "image";
        label.append(select);
        box.append(label);
      }
      const src = field(
        box,
        kind === "gallery" ? "url" : "src",
        kind === "gallery" ? "Image address" : "Media address",
        value.url || value.src,
      );
      const uploadInput = node("input");
      uploadInput.type = "file";
      uploadInput.accept = "image/jpeg,image/png,image/webp";
      uploadInput.setAttribute("aria-label", "Upload company image");
      uploadInput.onchange = () =>
        act(async () => {
          if (uploadInput.files[0]) {
            src.value = await upload(uploadInput.files[0]);
            const type = box.querySelector('[data-key="type"]');
            if (type) type.value = "image";
          }
        });
      box.append(uploadInput);
      if (kind === "gallery") field(box, "tag", "Gallery tag", value.tag);
      field(box, "caption", "Caption", value.caption);
    }
    const controls = node("div");
    controls.className = "actions";
    for (const [title, fn] of [
      [
        "Move up",
        () => {
          if (box.previousElementSibling)
            box.parentElement.insertBefore(box, box.previousElementSibling);
        },
      ],
      ["Remove", () => box.remove()],
    ]) {
      const button = node("button", title);
      button.type = "button";
      button.onclick = fn;
      controls.append(button);
    }
    box.append(controls);
    return box;
  }
  const values = (id) =>
    [...$(id).children].map((box) =>
      Object.fromEntries(
        [...box.querySelectorAll("[data-key]")].map((input) => [
          input.dataset.key,
          input.value,
        ]),
      ),
    );
  async function load() {
    if (loading) return;
    loading = true;
    form.hidden = true;
    try {
      current = await api("/" + encodeURIComponent($("companySelect").value));
      for (const [key, value] of Object.entries(current.company))
        if (form.elements[key] && typeof value === "string")
          form.elements[key].value = value;
      for (const [key, value] of Object.entries(current.company.siteSettings))
        if (form.elements[key] && typeof value === "string")
          form.elements[key].value = value;
      $("mediaEditor").replaceChildren(
        ...current.company.siteSettings.welcomeMedia.map((v) =>
          editor("media", v),
        ),
      );
      $("offerEditor").replaceChildren(
        ...current.company.siteSettings.offerSections.map((v) =>
          editor("offer", v),
        ),
      );
      $("galleryEditor").replaceChildren(
        ...current.company.gallery.map((v) => editor("gallery", v)),
      );
      $("gpgFeatures").hidden = $("companySelect").value !== "2";
      $("gpgFolderNote").hidden = $("companySelect").value !== "2";
      $("preview").href =
        "company.html?id=" + encodeURIComponent($("companySelect").value);
      form.hidden = false;
      msg("Saved website settings loaded.");
    } finally {
      loading = false;
    }
  }
  $("companySelect").onchange = () => act(load);
  $("reload").onclick = () => act(load);
  $("addMedia").onclick = () => $("mediaEditor").append(editor("media"));
  $("addOffer").onclick = () => $("offerEditor").append(editor("offer"));
  $("addGallery").onclick = () => $("galleryEditor").append(editor("gallery"));
  for (const input of document.querySelectorAll("[data-upload]"))
    input.onchange = () =>
      act(async () => {
        if (input.files[0])
          form.elements[input.dataset.upload].value = await upload(
            input.files[0],
          );
      });
  $("addCompanyEmail").onclick = () => {
    const email = prompt("Additional company email address:")?.trim();
    if (!email) return;
    const input = form.elements.email;
    const existing = input.value.split(",").map(value => value.trim()).filter(Boolean);
    if (existing.some(value => value.toLowerCase() === email.toLowerCase())) { msg("That email address is already listed.", true); return; }
    if (existing.length >= 10) { msg("You can list up to 10 company email addresses.", true); return; }
    const check = document.createElement("input"); check.type = "email"; check.value = email;
    if (email.includes(",") || email.length > 254 || !check.checkValidity()) { msg("Enter one valid email address.", true); return; }
    input.value = [...existing, email].join(", ");
    msg("Email added to the form. Save company contacts to publish it.");
  };
  $("saveContacts").onclick = async () => {
    const button = $("saveContacts"), status = $("contactSaveStatus");
    if (savingContacts || loading || uploads || !current) return;
    savingContacts = true;
    $("reload").disabled = true;
    const id = $("companySelect").value;
    button.disabled = true;
    $("saveContactsBottom").disabled = true;
    $("save").disabled = true;
    $("companySelect").disabled = true;
    status.textContent = "Saving company contacts…";
    try {
      const contacts = {};
      for (const key of ["phone","email","whatsapp","address","hours"]) {
        const input = form.elements[key];
        if (!input.reportValidity()) throw Error("Check the company contact fields.");
        contacts[key] = input.value.trim();
      }
      await api("/" + encodeURIComponent(id) + "/contacts", {version:current.version,contacts});
      const saved = await api("/" + encodeURIComponent(id));
      current.version = saved.version;
      Object.assign(current.company.siteSettings, saved.company.siteSettings);
      status.textContent = "Company contacts saved and published. Open the company preview to view them.";
      msg("Company contacts saved and published.");
    } catch (e) {
      status.textContent = e.message;
      msg(e.message, true);
    } finally {
      savingContacts = false;
      $("reload").disabled = false;
      button.disabled = false;
      $("saveContactsBottom").disabled = false;
      $("save").disabled = uploads > 0;
      $("companySelect").disabled = false;
    }
  };
  $("saveContactsBottom").onclick = () => $("saveContacts").click();
  form.addEventListener("invalid", (e) => {
    msg("Not saved. Check the highlighted field: " + (e.target.closest("label")?.textContent.trim() || e.target.name || "website details"), true);
  }, true);
  form.onsubmit = (e) => {
    e.preventDefault();
    if (savingContacts) return;
    act(async () => {
      if (uploads)
        throw Error("Wait for the image upload to finish before saving.");
      if (!current || loading) throw Error("Wait for the saved company settings to load.");
      $("save").disabled = true;
      $("saveContacts").disabled = true;
      $("saveContactsBottom").disabled = true;
      $("companySelect").disabled = true;
      $("reload").disabled = true;
      msg("Saving company website settings and contacts...");
      try {
        const company = {};
        for (const key of [
          "name",
          "info",
          "description",
          "color",
          "logo",
          "banner",
        ])
          company[key] = form.elements[key].value;
        company.gallery = values("galleryEditor");
        company.siteSettings = {};
        for (const key of [
          "welcomeTitle",
          "welcomeText",
          "offerIntro",
          "phone",
          "email",
          "whatsapp",
          "address",
          "hours",
          "featureImage",
          "deliveryImage",
          "stayImage",
          "stayRoomImage",
          "stayLoungeImage",
        ])
          company.siteSettings[key] = form.elements[key].value;
        company.siteSettings.offerSections = values("offerEditor");
        company.siteSettings.welcomeMedia = values("mediaEditor");
        await api("/" + encodeURIComponent($("companySelect").value), {
          version: current.version,
          company,
        });
        const verified = await api("/" + encodeURIComponent($("companySelect").value));
        for (const key of ["phone", "email", "whatsapp", "address", "hours"]) {
          if (verified.company.siteSettings[key] !== company.siteSettings[key].trim())
            throw Error("The saved contacts could not be confirmed. Your entered details remain on this page; please try saving again.");
        }
        current.version = verified.version;
        msg("Company website settings and contacts saved and published. Refresh the company homepage to view them.");
      } finally {
        $("save").disabled = false;
        $("saveContacts").disabled = false;
        $("saveContactsBottom").disabled = false;
        $("companySelect").disabled = false;
        $("reload").disabled = false;
      }
    });
  };
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
  window.addEventListener("pagehide", () => {
    form.reset();
    $("mediaEditor").replaceChildren();
    $("galleryEditor").replaceChildren();
    current = null;
  });
  act(async () => {
    const result = await api();
    $("companySelect").replaceChildren(
      ...result.companies.map((c) => new Option(c.name, c.id)),
    );
    const id = new URLSearchParams(location.search).get("company");
    if (result.companies.some((c) => c.id === id))
      $("companySelect").value = id;
    $("returnLink").href = result.founder
      ? "founder.html#company-site-settings"
      : result.central
        ? "admin.html"
        : "company-office.html";
    $("returnLink").textContent = result.founder
      ? "Back to Site Settings"
      : result.central
        ? "Back to Trust Admin"
        : "Back to company offices";
    if (result.companies.length) await load();
    else msg("No company websites are assigned to this account.");
  });
})();
