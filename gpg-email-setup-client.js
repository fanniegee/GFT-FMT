(() => {
  "use strict";
  const root = document.getElementById("gpgEmailSetup");
  if (!root) return;
  const n = (tag, text) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    return e;
  };
  let loading = false,
    queued = false,
    generation = 0;
  window.clearGpgEmailSetup = () => {
    generation++;
    root.hidden = true;
    root.replaceChildren();
    document.getElementById("gpgEmailMenu")?.remove();
  };
  async function api(body) {
    const r = await fetch("/api/admin/gpg-email-setup", {
      cache: "no-store",
      ...(body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    });
    const v = await r.json();
    if (!r.ok)
      throw Object.assign(Error(v.error || "Cannot load email setup."), {
        status: r.status,
      });
    return v;
  }
  async function load() {
    if (loading) {
      queued = true;
      return;
    }
    loading = true;
    const started = generation;
    try {
      const saved = await api();
      if (started === generation) render(saved);
    } catch (e) {
      if (started === generation) {
        window.clearGpgEmailSetup();
        if (![401, 403].includes(e.status)) {
          root.hidden = false;
          root.append(n("p", e.message));
        }
      }
    } finally {
      loading = false;
      if (queued) {
        queued = false;
        load();
      }
    }
  }
  function render(saved) {
    root.replaceChildren();
    root.hidden = false;
    root.style.cssText = "border-top:4px solid #f28a18;overflow-wrap:anywhere";
    root.append(
      n("h2", "GPG email · Setup and credentials guide"),
      n(
        "p",
        "For Trust Super Admin and Trust Companies Manager. These setup records do not create mailboxes or connect the website automatically. Mailbox status below is recorded by your office, not verified by the system.",
      ),
    );
    if (!document.getElementById("gpgEmailMenu")) {
      const trading = document.querySelector(
        '.sidebar a[href="pitstop-manage.html"]',
      );
      if (trading) {
        const link = n("a", "GPG email setup");
        link.id = "gpgEmailMenu";
        link.className = "menu";
        link.href = "#gpg-email-setup";
        link.style.cssText = "color:inherit;text-decoration:none";
        link.onclick = (e) => {
          e.preventDefault();
          if (typeof window.showSec === "function") window.showSec("companies");
          root.scrollIntoView({ block: "start" });
        };
        trading.after(link);
      }
    }
    root.append(
      n(
        "p",
        "Selected company mailbox: gpgadmin@guvazafamilytrust.com. This uses the Trust domain’s existing mailbox package. This panel records setup details; it does not create mailboxes or change DNS.",
      ),
    );
    root.append(
      n(
        "p",
        "Mailbox creation was confirmed in Fasthosts on 5 December 2026. The provider lists mail.livemail.co.uk and smtp.livemail.co.uk; encrypted connections on ports 993 and 465 were checked without using your password. Sending and receiving with this mailbox have not been tested.",
      ),
    );
    if (saved.data.webmail && /^https:\/\//.test(saved.data.webmail)) {
      const webmail = n("a", "Open GPG Webmail");
      webmail.href = saved.data.webmail;
      webmail.target = "_blank";
      webmail.rel = "noopener noreferrer";
      webmail.style.cssText =
        "display:inline-block;padding:12px 18px;background:#f28a18;color:#111;border-radius:10px;font-weight:700;margin:12px 0";
      root.append(webmail);
    }
    const steps = n("details");
    steps.open = true;
    steps.append(n("summary", "How to create and connect the mailbox"));
    const list = n("ol");
    for (const line of [
      "Open Fasthosts → Email & Microsoft 365 → guvazafamilytrust.com. Use the included Mail Basic allowance and select gpgadmin@guvazafamilytrust.com. Confirm capacity before adding a mailbox; do not choose a paid upgrade unless authorised.",
      "Create only gpgadmin@guvazafamilytrust.com. Use a strong password; keep passwords in your approved password manager and share access only with the responsible office.",
      "Retain the existing Trust domain mail routing and website records. If Fasthosts reports a mail routing problem, use its exact MX, SPF, DKIM and DMARC instructions; do not replace working records simply because this company mailbox was added.",
      "Use the provider’s confirmed webmail address, or add each mailbox to your email app using its full email address as username, the confirmed IMAP/SMTP servers, encrypted ports and its own password.",
      "Check sending and receiving from each mailbox. Record the status below only after completing that step. Website order and booking notifications are a separate server integration; this mailbox does not enable automatic sending by itself.",
    ])
      list.append(n("li", line));
    steps.append(list);
    root.append(steps);
    const links = n("p");
    for (const [title, url] of [
      ["Open Fasthosts email", "https://admin.fasthosts.co.uk/email-hosting/"],
      ["Provider email help", "https://www.fasthosts.co.uk/guides"],
    ]) {
      const a = n("a", title);
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.style.cssText =
        "display:inline-block;margin:8px 20px 8px 0;color:#93c5fd;text-decoration:underline";
      links.append(a);
    }
    root.append(links);
    const form = n("form"),
      grid = n("div");
    grid.style.cssText =
      "display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:16px";
    const fields = {};
    for (const [key, title, type] of [
      ["provider", "Email provider", "text"],
      ["webmail", "Confirmed webmail URL (HTTPS)", "url"],
      ["imapHost", "Confirmed incoming IMAP server", "text"],
      ["imapPort", "IMAP encrypted port", "number"],
      ["smtpHost", "Confirmed outgoing SMTP server", "text"],
      ["smtpPort", "SMTP encrypted port", "number"],
      [
        "credentialLocation",
        "Password manager record name / access instructions (no passwords)",
        "text",
      ],
    ]) {
      const label = n("label", title),
        input = n("input");
      input.name = key;
      input.type = type;
      input.value = saved.data[key] ?? "";
      input.maxLength = key === "webmail" ? 500 : 300;
      if (type === "number") {
        input.min = 1;
        input.max = 65535;
      }
      input.style.cssText =
        "display:block;width:100%;min-width:0;box-sizing:border-box";
      label.append(input);
      fields[key] = input;
      grid.append(label);
    }
    const tlsLabel = n("label", "SMTP encryption"),
      tls = n("select");
    for (const [value, title] of [
      ["UNCONFIRMED", "Not yet confirmed"],
      ["SSL_TLS", "SSL/TLS"],
      ["STARTTLS", "STARTTLS"],
    ])
      tls.add(new Option(title, value));
    tls.value = saved.data.smtpSecurity;
    tlsLabel.append(tls);
    grid.append(tlsLabel);
    const statuses = {};
    for (const key of ["admin"]) {
      const label = n(
          "label",
          (saved.username || "gpgadmin") + "@" + saved.domain,
        ),
        select = n("select");
      for (const [value, title] of [
        ["PLANNED", "Creation not yet recorded"],
        ["CREATED", "Created at provider (office recorded)"],
        [
          "SEND_RECEIVE_CHECKED",
          "Sending and receiving checked (office recorded)",
        ],
      ])
        select.add(new Option(title, value));
      select.value = saved.data.mailboxes[key];
      select.style.cssText = "display:block;width:100%;min-width:0";
      label.append(select);
      statuses[key] = select;
      grid.append(label);
    }
    form.append(
      grid,
      n(
        "p",
        "Login username: the full mailbox address shown above. Password: obtain it securely from the password manager; never enter it in this panel. Incoming connections must use SSL/TLS.",
      ),
    );
    const status = n("p");
    status.setAttribute("role", "status");
    const save = n("button", "Save connection details");
    save.type = "submit";
    const reload = n("button", "Reload saved details");
    reload.type = "button";
    reload.onclick = load;
    form.append(save, reload, status);
    form.onsubmit = async (e) => {
      e.preventDefault();
      save.disabled = true;
      reload.disabled = true;
      status.textContent = "Saving…";
      try {
        const data = { ...saved.data, smtpSecurity: tls.value, mailboxes: {} };
        for (const [key, input] of Object.entries(fields))
          data[key] = key.endsWith("Port")
            ? input.value
              ? Number(input.value)
              : null
            : input.value.trim();
        for (const [key, input] of Object.entries(statuses))
          data.mailboxes[key] = input.value;
        const v = await api({ version: saved.version, data });
        saved.version = v.version;
        saved.data = data;
        status.textContent =
          "Connection details saved. Provider mailbox creation and connectivity are separate steps.";
      } catch (e) {
        status.textContent = e.message;
        if ([401, 403].includes(e.status)) window.clearGpgEmailSetup();
      } finally {
        save.disabled = false;
        reload.disabled = false;
      }
    };
    root.append(form);
  }
  window.refreshGpgEmailSetup = load;
  load();
})();
