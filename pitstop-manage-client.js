(() => {
  "use strict";
  const $ = (id) => document.getElementById(id),
    node = (tag, text) => {
      const n = document.createElement(tag);
      n.textContent = text;
      return n;
    };
  let data,
    productId = null;
  const status = (text, error = false) => {
    $("manageStatus").textContent = text;
    $("manageStatus").classList.toggle("pit-error", error);
    $("productStatus").textContent = text;
    $("productStatus").classList.toggle("pit-error", error);
    if (error && $("manageContent").hidden) $("manageStatus").scrollIntoView({ block: "center" });
  };
  async function api(url, body) {
    const r = await fetch("/api/pitstop/manage" + url, {
        cache: "no-store",
        headers: body ? { "Content-Type": "application/json" } : {},
        ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(30000),
      }),
      v = await r.json().catch(() => { throw Error("The server did not return a save confirmation. Refresh the page and sign in again if needed."); });
    if (!r.ok || !v.ok) {
      if ([401, 403].includes(r.status)) {
        $("manageContent").hidden = true;
        $("managementOrders").replaceChildren();
      }
      throw Error(v.error || "Unable to complete this action.");
    }
    return v;
  }
  async function action(fn) {
    try {
      await fn();
    } catch (e) {
      status(e.name === "TimeoutError" ? "The save confirmation took too long. Check your connection and retry; your product will not be duplicated." : e.message, true);
    }
  }
  function zoneEditor(z) {
    const box = node("fieldset", "");
    box.dataset.id = z.id;
    const title = node("legend", "Delivery area");
    box.append(title);
    for (const [key, label] of [
      ["name", "Area name"],
      ["fee", "Delivery fee"],
      ["minimum", "Minimum order"],
    ]) {
      const l = node("label", label),
        i = document.createElement("input");
      i.dataset.key = key;
      i.value = z[key];
      i.required = true;
      l.append(i);
      box.append(l);
    }
    const l = node("label", " Active"),
      i = document.createElement("input");
    i.type = "checkbox";
    i.dataset.key = "active";
    i.checked = z.active;
    l.prepend(i);
    box.append(l);
    const remove = node("button", "Remove area");
    remove.type = "button";
    remove.className = "secondary";
    remove.onclick = () => box.remove();
    box.append(remove);
    return box;
  }
  function product(p) {
    productId = p?.id || null;
    $("productPicker").value = productId || "";
    $("productEditorTitle").textContent = p ? "Editing: " + p.name : "Create a new product";
    const f = $("productForm");
    f.reset();
    for (const key of ["name", "description", "category", "image", "price"])
      f.elements[key].value =
        p?.[key] ??
        (key === "category"
          ? "MEALS"
          : key === "image"
            ? "assets/GPG-Slides/pitstop-dining.jpg"
            : "");
    f.elements.available.checked = Boolean(p?.available);
  }
  function editorItem(kind, value) {
    const box = node("fieldset", "");
    const fields =
      kind === "offer"
        ? [
            ["title", "Title"],
            ["text", "Description"],
          ]
        : [
            ["type", "Type"],
            ["src", "Photo or video URL"],
            ["caption", "Caption"],
          ];
    for (const [key, label] of fields) {
      const l = node("label", label),
        i =
          key === "type"
            ? document.createElement("select")
            : document.createElement(key === "text" ? "textarea" : "input");
      if (key === "type") {
        i.add(new Option("Photo", "image"));
        i.add(new Option("Video", "video"));
      }
      i.dataset.key = key;
      i.value = value[key] || "";
      l.append(i);
      box.append(l);
    }
    if (kind === "media") {
      const upload = document.createElement("input");
      upload.type = "file";
      upload.accept = "image/jpeg,image/png,image/webp";
      upload.setAttribute("aria-label", "Upload showcase photo");
      upload.onchange = () =>
        action(async () => {
          const file = upload.files[0];
          if (!file) return;
          if (file.size > 10000000) throw Error("Choose an image under 10 MB.");
          const bitmap = await createImageBitmap(file),
            scale = Math.min(1, 1200 / bitmap.width, 1000 / bitmap.height),
            canvas = document.createElement("canvas");
          canvas.width = Math.round(bitmap.width * scale);
          canvas.height = Math.round(bitmap.height * scale);
          canvas
            .getContext("2d")
            .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          bitmap.close();
          const data = canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
          if (data.length > 850000) throw Error("Choose a smaller image.");
          const result = await api("/images", { data });
          box.querySelector('[data-key="src"]').value = result.image;
          box.querySelector('[data-key="type"]').value = "image";
          status("Photo uploaded. Save settings to publish.");
        });
      box.append(upload);
    }
    for (const [label, action] of [
      [
        "Move up",
        () => {
          if (box.previousElementSibling)
            box.parentElement.insertBefore(box, box.previousElementSibling);
        },
      ],
      ["Remove", () => box.remove()],
    ]) {
      const b = node("button", label);
      b.type = "button";
      b.className = "secondary";
      b.onclick = action;
      box.append(b);
    }
    return box;
  }
  const values = (id) =>
    [...$(id).children].map((box) =>
      Object.fromEntries(
        [...box.querySelectorAll("[data-key]")].map((i) => [
          i.dataset.key,
          i.value,
        ]),
      ),
    );
  async function load() {
    data = await api("");
    $("manageContent").hidden = false;
    $("storeContactSummary").textContent = [
      data.settings.phone,
      data.settings.address,
      data.settings.hours,
    ]
      .filter(Boolean)
      .join(" · ");
    const f = $("settingsForm");
    for (const [k, v] of Object.entries(data.settings))
      if (f.elements[k] && k !== "open") f.elements[k].value = v;
    f.elements.open.checked = data.settings.open;
    $("storageStatus").textContent = data.storageReady
      ? "Encrypted customer storage is configured. Online payments still require an authorised merchant provider."
      : "Before accepting orders or enquiries: configure a persistent PITSTOP_DATA_KEY secret (32 random bytes, base64) in Render and retain a protected backup. Never enter the secret into this page.";
    $("zonesEditor").replaceChildren(...data.settings.zones.map(zoneEditor));
    $("productPicker").replaceChildren(new Option("Select a saved product to edit", ""));
    for (const p of data.products)
      $("productPicker").add(
        new Option(p.name + (p.available ? " · published" : " · draft"), p.id),
      );
    $("managersSection").hidden = !data.central;
    $("managerList").replaceChildren(
      ...data.managers.map((m) =>
        node("p", (m.name || m.admin_id) + " · " + (m.email || "")),
      ),
    );
    status("Management ready. Changes are saved to the server.");
  }
  $("addZone").onclick = () =>
    $("zonesEditor").append(
      zoneEditor({
        id: crypto.randomUUID(),
        name: "",
        fee: "",
        minimum: "",
        active: true,
      }),
    );
  $("settingsForm").onsubmit = (e) => {
    e.preventDefault();
    action(async () => {
      const f = e.currentTarget,
        settings = {
          ...data.settings,
          open: f.elements.open.checked,
          zones: [...$("zonesEditor").children].map((b) =>
            Object.fromEntries([
              ["id", b.dataset.id],
              ...["name", "fee", "minimum", "active"].map((k) => {
                const i = b.querySelector(`[data-key="${k}"]`);
                return [k, k === "active" ? i.checked : i.value];
              }),
            ]),
          ),
        };
      for (const k of ["currency", "deliveryNote"])
        settings[k] = f.elements[k].value;
      await api("/settings", { version: data.version, settings });
      await load();
      status("Store settings saved.");
    });
  };
  $("productPicker").onchange = (e) =>
    product(data.products.find((p) => p.id === e.target.value));
  $("newProduct").onclick = () => product();
  let savingProduct = false;
  $("productForm").addEventListener("invalid", (e) => {
    status("Please check " + (e.target.name || "the highlighted field") + ": " + e.target.validationMessage, true);
  }, true);
  $("productForm").onsubmit = async (e) => {
    e.preventDefault();
    if (savingProduct) return;
    const f = e.currentTarget;
    const button = f.querySelector('button[type="submit"]');
    savingProduct = true;
    button.disabled = true;
    button.textContent = "Saving�";
    status("Saving product to the server�");
    try {
    await action(async () => {
      const
        p = {
          ...(productId ? { id: productId } : {}),
          available: f.elements.available.checked,
        };
      for (const k of ["name", "description", "category", "image"])
        p[k] = f.elements[k].value;
      const entered = f.elements.price.value.trim();
      const currency = data.settings.currency;
      const amount = entered.replace(new RegExp("^(?:" + currency + "\\s*\\$?|\\$)\\s*", "i"), "");
      if (entered && !/^\d{1,10}(?:\.\d{1,2})?$/.test(amount))
        throw Error("Enter a price such as 12.00 in " + currency + ", with no commas and at most two decimal places.");
      if (p.available && (!entered || !/[1-9]/.test(amount)))
        throw Error("Set a price greater than zero before publishing this product.");
      p.price = entered ? amount : null;
      p.image = p.image.trim();
      if (!productId) productId = crypto.randomUUID();
      p.id = productId;
      const saved = await api("/products", p);
      await load();
      product(data.products.find((p) => p.id === saved.id));
      status(p.available ? "Product saved and published. Open the customer store to view it." : "Product saved as a draft. Tick Published & available and set a price to show it in the customer store.");
    });
    } finally {
      savingProduct = false;
      button.disabled = false;
      button.textContent = "Save product";
    }
  };
  $("managerForm").onsubmit = (e) => {
    e.preventDefault();
    action(async () => {
      await api("/managers", {
        email: e.currentTarget.elements.email.value,
        enabled: e.currentTarget.elements.enabled.checked,
      });
      await load();
      status("Company access updated.");
    });
  };
  for (const input of document.querySelectorAll("[data-image-target]"))
    input.onchange = () =>
      action(async () => {
        const file = input.files[0];
        if (!file) return;
        if (
          !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
          file.size > 10000000
        )
          throw Error("Choose a JPG, PNG or WebP under 10 MB.");
        const bitmap = await createImageBitmap(file),
          scale = Math.min(1, 1200 / bitmap.width, 1000 / bitmap.height),
          canvas = document.createElement("canvas");
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        canvas
          .getContext("2d")
          .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        const encoded = canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
        if (encoded.length > 850000)
          throw Error("This image is too large. Choose a smaller image.");
        const saved = await api("/images", { data: encoded });
        input.form.elements[input.dataset.imageTarget].value = saved.image;
        status(
          "Image uploaded. Save the associated product or settings to publish it.",
        );
        input.value = "";
      });
  const transitions = {
    RECEIVED: ["ACCEPTED", "CANCELLED"],
    ACCEPTED: ["PREPARING", "CANCELLED"],
    PREPARING: ["OUT_FOR_DELIVERY", "CANCELLED"],
    OUT_FOR_DELIVERY: ["DELIVERED"],
    DELIVERED: [],
    CANCELLED: [],
    ENQUIRY: ["CONTACTED", "CLOSED"],
    CONTACTED: ["CLOSED"],
    CLOSED: [],
  };
  async function orders() {
    const result = await api("/orders"),
      list = $("managementOrders");
    list.replaceChildren();
    for (const [kind, rows] of [
      ["ORDER", result.orders],
      ["STAY", result.stays],
      ["CATERING", result.catering || []],
    ])
      for (const r of rows) {
        const card = node("article", "");
        card.className = "pit-record";
        card.append(
          node(
            "h3",
            (kind === "ORDER"
              ? "Order "
              : kind === "CATERING"
                ? "Catering enquiry "
                : "Stay enquiry ") + r.id.slice(0, 8).toUpperCase(),
          ),
          node(
            "p",
            r.status +
              (kind === "ORDER"
                ? ` · ${r.currency} ${r.total} · ${r.payment_method} · ${r.payment_status}`
                : kind === "CATERING"
                  ? ` · ${String(r.event_date).slice(0, 10)} · ${r.guests} guests · ${r.contact.eventType} · ${r.contact.venue}`
                  : ` · ${String(r.arrival).slice(0, 10)} → ${String(r.departure).slice(0, 10)}`),
          ),
          node("p", r.contact.name + " · " + r.contact.phone),
          node("p", r.contact.address || r.contact.notes || ""),
        );
        if (r.contact.address) card.append(node("p", r.contact.notes || ""));
        if (kind === "ORDER")
          card.append(
            node(
              "p",
              r.items.map((i) => `${i.quantity} × ${i.name}`).join(" · "),
            ),
          );
        const select = document.createElement("select");
        select.add(new Option("Choose next status", ""));
        for (const value of transitions[r.status] || [])
          select.add(new Option(value.replaceAll("_", " "), value));
        const reason = document.createElement("input");
        reason.placeholder = "Reason / delivery note";
        reason.maxLength = 300;
        reason.setAttribute("aria-label", "Reason for status change");
        const button = node("button", "Record update");
        button.type = "button";
        button.onclick = () =>
          action(async () => {
            if (!select.value || reason.value.trim().length < 2)
              throw Error("Select the next status and enter a reason.");
            await api("/status", {
              kind,
              id: r.id,
              from: r.status,
              to: select.value,
              reason: reason.value,
            });
            await orders();
            status("Status recorded.");
          });
        if (select.options.length > 1) card.append(select, reason, button);
        list.append(card);
      }
    if (
      !result.orders.length &&
      !result.stays.length &&
      !result.catering?.length
    )
      list.append(node("p", "No orders, stay or catering enquiries yet."));
  }
  $("refreshOrders").onclick = () => action(orders);
  $("refreshAudit").onclick = () =>
    action(async () => {
      const v = await api("/audit");
      $("auditList").replaceChildren(
        ...v.events.map((e) =>
          node(
            "p",
            `${new Date(e.created_at).toLocaleString()} · ${e.actor} · ${e.action} · ${e.subject}`,
          ),
        ),
      );
    });
  window.addEventListener("pagehide", () => {
    $("managementOrders").replaceChildren();
    $("auditList").replaceChildren();
    document.querySelectorAll("form").forEach((f) => f.reset());
    data = null;
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
  action(async () => {
    await load();
    product();
  });
})();
