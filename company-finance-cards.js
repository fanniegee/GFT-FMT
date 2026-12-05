(() => {
  "use strict";
  const grids = new Set(),
    busy = new WeakSet();
  const node = (tag, text) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    return e;
  };
  function imageSource(value) {
    if (
      typeof value === "string" &&
      /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
    )
      return value;
    if (typeof value !== "string" || /[<>"'\r\n]/.test(value)) return null;
    if (
      /^(?:\.?\/)?assets\/[a-z0-9_./ %()-]+$/i.test(value) &&
      !value.includes("..")
    )
      return value;
    if (
      /^\/api\/(?:company-site-images|pitstop\/images)\/[a-f0-9-]{36}$/i.test(
        value,
      )
    )
      return value;
    try {
      const u = new URL(value);
      if (u.protocol === "https:") return u.href;
    } catch {}
    return null;
  }
  async function render(grid) {
    if (!grid || busy.has(grid)) return;
    grids.add(grid);
    busy.add(grid);
    try {
      const response = await fetch("/api/admin/company-wallets", {
        cache: "no-store",
      });
      if (!response.ok) throw Error("Company wallets unavailable.");
      const { wallets } = await response.json();
      grid.replaceChildren();
      if (!wallets.length) {
        grid.textContent = "No company records are registered in PostgreSQL.";
        return;
      }
      const totals = new Map();
      for (const w of wallets)
        if (w.currency_total != null) totals.set(w.currency, w.currency_total);
      if (totals.size) {
        const summary = node(
          "p",
          "Recorded balances by currency · " +
            Array.from(totals, ([c, b]) => c + " " + b).join(" · "),
        );
        summary.style.gridColumn = "1 / -1";
        grid.append(summary);
      }
      for (const wallet of wallets) {
        const card = node("article");
        card.className = "card company-finance-card";
        const color = /^#[a-f0-9]{6}$/i.test(wallet.color || "")
          ? wallet.color
          : "#64748b";
        card.style.cssText =
          "min-width:0;margin-bottom:0;display:flex;flex-direction:column;overflow-wrap:anywhere;border-left:1px solid var(--border,#334155);border-top:4px solid " +
          color +
          ";background:linear-gradient(140deg," +
          color +
          "22,transparent 70%),var(--card,#1e293b)";
        const source = imageSource(wallet.logo);
        if (source) {
          const logo = node("img");
          logo.src = source;
          logo.alt = wallet.name + " logo";
          logo.style.cssText =
            "width:72px;height:72px;object-fit:cover;border-radius:14px;display:block;flex:0 0 72px;margin-bottom:14px;background:#fff";
          logo.onerror = () => logo.remove();
          card.append(logo);
        }
        const title = node("h2", wallet.name);
        title.style.cssText = "font-size:20px;line-height:1.4;margin:0 0 12px";
        card.append(title);
        if (wallet.info) {
          const info = node("p", wallet.info);
          info.style.cssText = "font-size:12px;line-height:1.6;margin:0 0 14px";
          card.append(info);
        }
        const balance = node(
          "p",
          !wallet.wallet_id
            ? "Wallet not assigned"
            : wallet.balance == null
              ? "No ledger balance recorded"
              : wallet.currency + " " + wallet.balance,
        );
        balance.style.marginTop = "auto";
        card.append(balance);
        grid.append(card);
      }
    } catch (e) {
      grid.textContent = e.message || "Company wallets unavailable.";
    } finally {
      busy.delete(grid);
    }
  }
  window.renderCompanyFinanceCards = render;
  function refreshVisible() {
    for (const grid of grids)
      if (grid.isConnected && grid.getClientRects().length) render(grid);
  }
  window.addEventListener("focus", refreshVisible);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshVisible();
  });
  window.addEventListener("gft-branding-updated", refreshVisible);
  const timer = setInterval(() => {
    if (!document.hidden) refreshVisible();
  }, 30000);
  window.addEventListener("pagehide", () => clearInterval(timer));
})();
