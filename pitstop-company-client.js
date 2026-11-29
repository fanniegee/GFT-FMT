(() => {
  "use strict";
  if (new URLSearchParams(location.search).get("id") !== "2") return;
  document.body.classList.add('pitstop-company-theme');
  const section = document.createElement("section");
  section.className = "content pitstop";
  section.id = "pitstopServices";
  section.innerHTML = `<div class="pit-hero"><div><span class="eyebrow">Guvaza Pitstop Grill · Restaurant &amp; BnB</span><h1>Come for the food.<br>Stay for the rest.</h1><p>From our pastures to your table. Discover a place for meals, a comfortable stop and food delivered to your door.</p><div class="pit-actions"><a class="pit-button" href="pitstop-store.html">Order for delivery</a><a class="pit-button secondary" href="pitstop-store.html?install=1">Open / install Pitstop app</a><a class="pit-button secondary" href="pitstop-store.html#stay">Enquire about a stay</a></div><p id="pitstopCompanyContact"></p></div><img id="pitstopCompanyDining" src="assets/GPG-Slides/pitstop-dining.jpg" alt="Grilled meal reference photo"></div><div class="pit-grid"><article class="pit-card"><img src="assets/GPG-Slides/pitstop-dining.jpg" id="pitstopDiningCard" alt="A meal at the restaurant" loading="lazy"><h2>A table worth stopping for</h2><p>Bring family, friends or colleagues together around the table. Explore the company’s menu and ask the team about dining arrangements and your food requirements.</p><a href="pitstop-store.html#menu">Explore the menu →</a></article><article class="pit-card"><img src="assets/pitstop-pantry.jpg" id="pitstopCompanyDelivery" alt="Fresh produce reference photo" loading="lazy"><h2>Your favourites, delivered</h2><p>Choose available products, select your delivery area and review the full price before ordering. Pay on delivery; secure online payment will follow when the merchant provider is connected.</p><a href="pitstop-store.html">Open the delivery store →</a></article><article class="pit-card"><img src="assets/pitstop-stay.jpg" id="pitstopCompanyStay" alt="Guesthouse exterior reference photo" loading="lazy"><h2>A restful place to pause</h2><p>Plan a meal and an overnight stop. Send your preferred dates and guest numbers; the team will confirm room availability, rates and booking terms directly.</p><a href="pitstop-store.html#stay">Plan your stay →</a></article></div><div class="pit-card"><h2>From the kitchen to your doorstep</h2><div class="pit-grid"><div><h3>1. Choose</h3><p>Find published meals, drinks and products in the live menu.</p></div><div><h3>2. Review</h3><p>Check your delivery area, address, item prices and delivery charge.</p></div><div><h3>3. Receive</h3><p>Follow your order status while the team prepares and delivers.</p></div></div><a class="pit-button" href="pitstop-store.html">Shop Pitstop Grill</a></div>`;
  const footer = document.getElementById("gft-public-footer");
  if (footer) footer.before(section);
  else document.body.append(section);
  fetch("/api/pitstop/public", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((v) => {
      if (!v?.ok) return;
      section.querySelector("#pitstopCompanyDining").src =
        v.settings.restaurantImage;
      section.querySelector("#pitstopDiningCard").src =
        v.settings.restaurantImage;
      section.querySelector("#pitstopCompanyStay").src = v.settings.stayImage;
      section.querySelector("#pitstopCompanyDelivery").src =
        v.settings.deliveryImage || "assets/pitstop-pantry.jpg";
      section.querySelector("#pitstopCompanyContact").textContent = [
        v.settings.phone,
        v.settings.address,
        v.settings.hours,
      ]
        .filter(Boolean)
        .join(" · ");
    })
    .catch(() => {});
})();
