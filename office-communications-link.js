(() => {
  const configured = document.currentScript?.dataset.office;
  let context =
    configured === "department"
      ? new URLSearchParams(location.search).get("department") || "tv"
      : configured || "trust";
  if (
    !["trust", "company", "clinic", "tv", "spotlight", "library"].includes(
      context,
    )
  )
    return;
  const anchor =
    document.getElementById("accountsGrid") ||
    document.getElementById("workspace") ||
    document.getElementById("dashboard") ||
    document.getElementById("sec-dashboard") ||
    document.querySelector("main");
  if (!anchor) return;
  const card = document.createElement("div");
  card.className = "card";
  card.hidden = true;
  card.style.cssText =
    "margin:16px 0;padding:22px;border-left:4px solid #6ba6ad;border-radius:14px;display:none";
  const h = document.createElement("h2");
  h.textContent = "Office suggestions & queries";
  const p = document.createElement("p");
  p.textContent =
    "Send platform development suggestions and office queries, respond to your team, and follow escalations to Main Admin & Founder.";
  const a = document.createElement("a");
  a.textContent = "Open office communications →";
  const count = document.createElement("p");
  const accountHelp = document.createElement("p");
  accountHelp.style.fontSize = "12px";
  card.append(h, p, a, count, accountHelp);
  if (anchor.id === "accountsGrid") anchor.append(card);
  else anchor.prepend(card);
  let running = false,
    timer;
  async function refresh() {
    if (running || document.hidden) return;
    running = true;
    try {
      if (configured === "company") {
        const r = await fetch("/api/company-offices/me", { cache: "no-store" });
        const v = r.ok ? await r.json() : null;
        context = v?.actor?.central ? "trust" : "company";
      }
      a.href = "office-communications.html?office=" + context;
      const root = ["tv", "spotlight", "library"].includes(context)
        ? "/api/staff-admin/" + context + "/office-messages"
        : "/api/office-messages/" + context;
      const r = await fetch(root + "/me", { cache: "no-store" }),
        v = r.ok ? await r.json() : null;
      if (v?.actor?.founder)
        p.textContent =
          "Review suggestions and queries submitted by Trust offices, reply and address them, and inspect their reporting history.";
      if (v?.ok)
        accountHelp.textContent =
          context === "trust"
            ? "Keep Trust Admin / Founder selected to read cases directed to your Trust office, including queries from company offices you supervise. You do not need their company login. Selecting another office checks its separate session and does not switch your account."
            : "Use your own signed-in office account to view its cases. Switching the office environment checks for a separate session; it does not grant access to another company or your supervisor’s inbox. Follow replies in your sent conversation.";
      card.hidden = !v?.ok;
      card.style.display = v?.ok ? "block" : "none";
      if (v?.ok)
        count.textContent = v.unread
          ? v.unread + " unread case" + (v.unread === 1 ? "" : "s")
          : "";
    } catch {
      card.hidden = true;
      card.style.display = "none";
    } finally {
      running = false;
    }
  }
  const begin = () => {
    clearInterval(timer);
    timer = setInterval(refresh, 15000);
    refresh();
  };
  begin();
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  document.addEventListener("submit", () => setTimeout(refresh, 1200));
  document.addEventListener("click", (event) => {
    if (card.hidden && event.target.closest("button"))
      setTimeout(refresh, 1200);
  });
  window.addEventListener("pagehide", () => clearInterval(timer));
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) begin();
  });
})();
