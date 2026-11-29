(() => {
  "use strict";
  const $ = (id) => document.getElementById(id),
    node = (tag, text, cls) => {
      const n = document.createElement(tag);
      n.textContent = text;
      if (cls) n.className = cls;
      return n;
    };
  let data,
    category = "ALL",
    cart = new Map(),
    priced = null,
    pendingOrder = null,
    pendingStay = null;
  const money = (v, c = data?.settings.currency || "") => `${c} ${v}`;
  async function api(url, body) {
    const r = await fetch("/api/pitstop/" + url, {
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {},
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
    const v = await r.json();
    if (!r.ok || !v.ok)
      throw Object.assign(
        Error(v.error || "Unable to complete this request."),
        { status: r.status },
      );
    return v;
  }
  const message = (id, text, error = false) => {
    const n = $(id);
    n.textContent = text;
    n.classList.toggle("pit-error", error);
  };
  const protect = () => {
    if (pendingOrder) {
      message(
        "orderStatus",
        "Retry the pending submission before changing the basket.",
        true,
      );
      return true;
    }
    return false;
  };
  function invalidate() {
    priced = null;
    $("quoteSummary").hidden = true;
    $("placeOrder").disabled = true;
  }
  function basket() {
    return {
      zoneId: $("deliveryZone").value,
      items: [...cart].map(([id, quantity]) => ({ id, quantity })),
    };
  }
  function renderCart() {
    const list = $("cartItems");
    list.replaceChildren();
    if (!cart.size) list.append(node("p", "Your basket is empty."));
    for (const [id, quantity] of cart) {
      const p = data.products.find((p) => p.id === id),
        row = node("div", "", "pit-cart-row"),
        qty = document.createElement("input");
      qty.type = "number";
      qty.min = 1;
      qty.max = 20;
      qty.value = quantity;
      qty.setAttribute("aria-label", p.name + " quantity");
      qty.onchange = () => {
        if (protect()) {
          qty.value = quantity;
          return;
        }
        if (
          !Number.isInteger(+qty.value) ||
          +qty.value < 1 ||
          +qty.value > 20
        ) {
          qty.value = quantity;
          return;
        }
        cart.set(id, +qty.value);
        invalidate();
        renderCart();
      };
      const remove = node("button", "Remove");
      remove.type = "button";
      remove.onclick = () => {
        if (protect()) return;
        cart.delete(id);
        invalidate();
        renderCart();
      };
      row.append(node("span", p.name + " · " + money(p.price)), qty, remove);
      list.append(row);
    }
  }
  function renderProducts() {
    const list = $("products");
    list.replaceChildren();
    const items = data.products.filter(
      (p) => category === "ALL" || p.category === category,
    );
    if (!items.length)
      list.append(
        node("p", "The team has not published products in this category yet."),
      );
    for (const p of items) {
      const card = node("article", "", "pit-card"),
        img = document.createElement("img");
      img.src = p.image;
      img.alt = p.name;
      img.loading = "lazy";
      const add = node("button", "Add to basket");
      add.type = "button";
      add.disabled = !data.settings.open;
      add.onclick = () => {
        if (protect()) return;
        if (cart.size >= 20 && !cart.has(p.id)) {
          message("orderStatus", "Choose up to 20 different products.", true);
          return;
        }
        cart.set(p.id, Math.min(20, (cart.get(p.id) || 0) + 1));
        invalidate();
        renderCart();
        message("orderStatus", p.name + " added.");
      };
      card.append(
        img,
        node("h3", p.name),
        node("p", p.description, "pit-muted"),
        node("p", money(p.price), "price"),
        add,
      );
      list.append(card);
    }
  }
  async function history() {
    try {
      const v = await api("my-orders"),
        list = $("historyList");
      list.replaceChildren();
      if (!v.orders.length && !v.stays.length)
        list.append(
          node(
            "p",
            "No orders or stay enquiries are linked to this browser yet.",
          ),
        );
      for (const o of v.orders) {
        const card = node("article", "", "pit-record");
        card.append(
          node("h3", "Order " + o.id.slice(0, 8).toUpperCase()),
          node(
            "p",
            o.status.replaceAll("_", " ") + " · " + money(o.total, o.currency),
          ),
          node("small", "Reference: " + o.id),
          node(
            "small",
            (o.payment_method === "ONLINE"
              ? "Online payment"
              : "Pay on delivery") +
              " · " +
              o.payment_status.replaceAll("_", " "),
          ),
          node(
            "p",
            o.items.map((i) => `${i.quantity} × ${i.name}`).join(" · "),
          ),
        );
        list.append(card);
      }
      for (const s of v.stays) {
        const card = node("article", "", "pit-record");
        card.append(
          node("h3", "Stay enquiry"),
          node(
            "p",
            `${String(s.arrival).slice(0, 10)} → ${String(s.departure).slice(0, 10)} · ${s.guests} guests · ${s.status}`,
          ),
          node("small", "Reference: " + s.id),
        );
        list.append(card);
      }
    } catch (e) {
      message("storeStatus", e.message, true);
    }
  }
  async function load() {
    try {
      data = await api("public");
      $("storeHero").src = data.settings.restaurantImage;
      $("stayHero").src = data.settings.stayImage;
      $("stayRoomPhoto").src =
        data.settings.stayRoomImage || "assets/pitstop-bedroom.jpg";
      $("stayLoungePhoto").src =
        data.settings.stayLoungeImage || "assets/pitstop-lounge.jpg";
      $("storeContact").textContent = [
        data.settings.phone,
        data.settings.address,
        data.settings.hours,
      ]
        .filter(Boolean)
        .join(" · ");
      $("deliveryNote").textContent = data.settings.deliveryNote;
      message(
        "storeStatus",
        data.settings.open
          ? "Ordering is open. Review your total and choose a payment method."
          : "Ordering is currently closed. You can explore the company and check back for the menu.",
      );
      const select = $("deliveryZone");
      select.replaceChildren(new Option("Choose your delivery area", ""));
      for (const z of data.settings.zones.filter((z) => z.active))
        select.add(new Option(z.name + " · Delivery " + money(z.fee), z.id));
      const tabs = $("categoryTabs");
      for (const [key, label] of [
        ["ALL", "All"],
        ["MEALS", "Meals"],
        ["DRINKS", "Drinks"],
        ["PANTRY", "Pantry & produce"],
      ]) {
        const b = node("button", label);
        b.type = "button";
        b.setAttribute("aria-pressed", key === category);
        b.onclick = () => {
          category = key;
          tabs
            .querySelectorAll("button")
            .forEach((x) => x.setAttribute("aria-pressed", x === b));
          renderProducts();
        };
        tabs.append(b);
      }
      const online = Boolean(data.onlineAvailable);
      $("onlineChoice").disabled = !online;
      $("onlineHelp").textContent = online
        ? "Pay securely on the merchant provider’s payment page."
        : "Online payment will be available after the company connects its merchant provider.";
      renderProducts();
      await history();
    } catch (e) {
      message("storeStatus", e.message, true);
    }
  }
  $("deliveryZone").onchange = () => {
    if (protect()) {
      return;
    }
    invalidate();
  };
  $("reviewOrder").onclick = async () => {
    if (protect()) return;
    try {
      const result = await api("quote", basket());
      priced = result.quote;
      const box = $("quoteSummary");
      box.replaceChildren(
        node("p", "Items: " + money(priced.subtotal)),
        node("p", "Delivery: " + money(priced.delivery)),
        node("strong", "Total: " + money(priced.total)),
      );
      box.hidden = false;
      $("placeOrder").disabled = false;
      message(
        "orderStatus",
        "Check your delivery details and confirm your order.",
      );
    } catch (e) {
      invalidate();
      message("orderStatus", e.message, true);
    }
  };
  function lockOrder(locked) {
    $("checkoutForm")
      .querySelectorAll("input,textarea,select,button")
      .forEach((n) => {
        if (n.id !== "placeOrder" && n.id !== "onlineChoice")
          n.disabled = locked;
      });
    $("onlineChoice").disabled = locked || !data?.onlineAvailable;
  }
  $("checkoutForm").onsubmit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!priced && !pendingOrder) return;
    const button = $("placeOrder");
    button.disabled = true;
    try {
      if (!pendingOrder) {
        const values = new FormData(e.currentTarget);
        pendingOrder = {
          ...basket(),
          requestId: crypto.randomUUID(),
          quoteHash: priced.quoteHash,
          paymentMethod: values.get("paymentMethod"),
          contact: Object.fromEntries(
            ["name", "phone", "address", "notes"].map((k) => [
              k,
              values.get(k),
            ]),
          ),
          acknowledge: true,
        };
      }
      lockOrder(true);
      const result = await api("orders", pendingOrder);
      const method = pendingOrder.paymentMethod;
      pendingOrder = null;
      cart.clear();
      priced = null;
      form.reset();
      lockOrder(false);
      renderCart();
      $("quoteSummary").hidden = true;
      message(
        "orderStatus",
        "Order received. Reference: " +
          result.id +
          ". " +
          (method === "PAY_ON_DELIVERY"
            ? "Payment is due on delivery."
            : "Complete payment using the secure provider link."),
      );
      if (result.checkoutUrl) {
        const target = new URL(result.checkoutUrl);
        if (target.protocol !== "https:")
          throw Error("Payment destination could not be verified.");
        location.assign(target.href);
      }
      await history();
    } catch (error) {
      if ([400, 401, 403, 409, 415].includes(error.status)) {
        pendingOrder = null;
        lockOrder(false);
        invalidate();
      } else {
        button.disabled = false;
        button.textContent = "Retry same order";
      }
      message(
        "orderStatus",
        error.message +
          (pendingOrder
            ? " Retry this same submission; do not start a second order."
            : ""),
        true,
      );
    } finally {
      if (!pendingOrder) button.textContent = "Place order";
    }
  };
  $("stayForm").onsubmit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget,
      button = form.querySelector("button");
    button.disabled = true;
    try {
      if (!pendingStay) {
        const f = new FormData(e.currentTarget);
        pendingStay = {
          requestId: crypto.randomUUID(),
          arrival: f.get("arrival"),
          departure: f.get("departure"),
          guests: +f.get("guests"),
          name: f.get("name"),
          phone: f.get("phone"),
          notes: f.get("notes"),
        };
      }
      const v = await api("stays", pendingStay);
      pendingStay = null;
      form.reset();
      message(
        "stayStatus",
        "Enquiry received. Reference: " +
          v.id +
          ". The team will contact you; this is not a confirmed booking.",
      );
      await history();
    } catch (error) {
      if ([400, 401, 403, 409, 415].includes(error.status)) pendingStay = null;
      message(
        "stayStatus",
        error.message +
          (pendingStay ? " Retry to resend the same enquiry." : ""),
        true,
      );
    } finally {
      button.disabled = false;
    }
  };
  $("refreshHistory").onclick = history;
  window.addEventListener("pagehide", () => {
    pendingOrder = null;
    pendingStay = null;
    cart.clear();
    document.querySelectorAll("form").forEach((f) => f.reset());
    $("historyList").replaceChildren();
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
  load();
})();

// Display the Trust's centrally managed public contact details.
(() => {
  const year=document.getElementById('pitFooterYear');if(year)year.textContent=new Date().getFullYear();
  const mount=document.getElementById('pitTrustContacts');if(!mount)return;
  fetch('/api/config/public',{credentials:'omit'}).then(r=>r.ok?r.json():null).then(v=>{
    if(!v?.ok||!v.config?.contact)return;
    const c=v.config.contact, items=[];
    const email=typeof v.config.email==='string'&&v.config.email.trim()?v.config.email:c.email;
    function add(value,href){if(typeof value!=='string'||!value.trim())return;const el=document.createElement(href?'a':'span');el.textContent=value;if(href)el.href=href;items.push(el);}
    add(c.address);if(typeof c.phone==='string')add(c.phone,'tel:'+c.phone.replace(/[^+0-9]/g,''));
    if(typeof email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))add(email,'mailto:'+email);
    if(typeof c.whatsapp==='string'&&c.whatsapp.replace(/\D/g,'')){const a=document.createElement('a');a.textContent='WhatsApp';a.href='https://wa.me/'+c.whatsapp.replace(/\D/g,'');items.push(a);}
    if(items.length)mount.replaceChildren(...items);
  }).catch(()=>{});
})();
