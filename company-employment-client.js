(() => {
  "use strict";
  const $ = (id) => document.getElementById(id),
    node = (tag, text) => {
      const el = document.createElement(tag);
      if (text !== undefined) el.textContent = text;
      return el;
    };
  let me,
    data,
    amending = null,
    pending = null,
    busy = false;
  const msg = (value, error = false) => {
    $("status").textContent = value;
    $("status").classList.toggle("error", error);
  };
  const label = (v) =>
    v
      .replaceAll("_", " ")
      .toLowerCase()
      .replace(/^./, (c) => c.toUpperCase());
  const company = () => $("companySelect").value,
    base = () => "/companies/" + encodeURIComponent(company());
  async function api(path = "", body) {
    const r = await fetch("/api/company-employment" + path, {
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {},
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
    const v = await r.json();
    if (!r.ok || !v.ok) {
      if ([401, 403].includes(r.status)) {
        $("content").hidden = true;
        $("signIn").hidden = false;
        clear();
      }
      throw Object.assign(
        Error(v.error || "Unable to complete the employment action."),
        { status: r.status },
      );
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
  function clear() {
    for (const id of [
      "employeeList",
      "reportList",
      "auditList",
      "employeeHistory",
      "globalInbox",
    ])
      $(id).replaceChildren();
    document.querySelectorAll("form").forEach((f) => f.reset());
  }
  function button(parent, title, fn) {
    const b = node("button", title);
    b.type = "button";
    b.onclick = () =>
      act(async () => {
        b.disabled = true;
        try {
          await fn();
        } finally {
          b.disabled = false;
        }
      });
    parent.append(b);
  }
  function card(parent, title, status) {
    const n = node("article");
    n.className = "record";
    n.append(node("h3", title));
    const badge = node("span", label(status));
    badge.className = "badge";
    n.append(badge);
    parent.append(n);
    return n;
  }
  const fields = [
    "fullName",
    "jobTitle",
    "department",
    "employmentType",
    "startDate",
    "contractEndDate",
    "supervisor",
    "contractReference",
    "email",
    "phone",
  ];
  function resetAppointment() {
    amending = null;
    $("employeeForm").reset();
    $("employeeForm").elements.employeeNumber.readOnly = false;
    $("formTitle").textContent = "Record an appointment";
  }
  function reporting(parent, ev, notifications) {
    const n = card(
      parent,
      label(ev.action) +
        " · " +
        ev.snapshot.details.fullName +
        " · Version " +
        ev.version,
      ev.snapshot.status,
    );
    n.append(node("p", "Recorded by " + (ev.created_name || ev.created_by)));
    n.append(
      node(
        "p",
        "Effective " +
          String(ev.effective_date).slice(0, 10) +
          " · " +
          ev.reason,
      ),
      node("p", "Source: " + ev.evidence),
    );
    for (const stage of ["CENTRAL", "TRUST", "FOUNDER"]) {
      const item = notifications.find(
        (v) => v.event_id === ev.id && v.stage === stage,
      );
      if (!item) continue;
      const p = node(
        "p",
        {
          CENTRAL: "Central Companies Management",
          TRUST: "Trust Admin",
          FOUNDER: "Founder",
        }[stage] +
          " · " +
          label(item.status) +
          (item.acknowledged_by
            ? " · " + (item.acknowledged_name || item.acknowledged_by)
            : ""),
      );
      if (item.acknowledgement)
        p.append(node("span", " · " + item.acknowledgement));
      n.append(p);
      if (item.status === "PENDING" && me.actor.stage === stage)
        button(n, "Acknowledge this event", async () => {
          const note = prompt(
            "Review note and supporting reference (at least five characters):",
          );
          if (!note) return;
          await api(base() + "/notifications/" + item.id + "/acknowledge", {
            note,
          });
          await load();
        });
    }
  }
  async function showHistory(employee) {
    const history = await api(
      base() + "/employees/" + employee.id + "/history",
    );
    $("employeeHistory").replaceChildren(
      node("h3", "Full employment history · " + employee.details.fullName),
    );
    for (const ev of history.events)
      reporting($("employeeHistory"), ev, history.notifications);
    $("employeeHistory").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function renderEmployees() {
    const q = $("search").value.trim().toLowerCase();
    $("employeeList").replaceChildren();
    for (const e of data.employees.filter((e) =>
      [
        e.employee_number,
        e.details.fullName,
        e.details.jobTitle,
        e.details.department,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q),
    )) {
      const n = card($("employeeList"), e.details.fullName, e.status);
      n.append(
        node(
          "p",
          e.employee_number +
            " · " +
            e.details.jobTitle +
            " · " +
            e.details.department,
        ),
        node(
          "p",
          label(e.details.employmentType) +
            " · Starts " +
            e.details.startDate +
            (e.details.contractEndDate
              ? " · Contract ends " + e.details.contractEndDate
              : ""),
        ),
        node(
          "p",
          "Supervisor: " +
            e.details.supervisor +
            " · Contract: " +
            e.details.contractReference,
        ),
      );
      if (e.details.email || e.details.phone)
        n.append(
          node(
            "p",
            [e.details.email, e.details.phone].filter(Boolean).join(" · "),
          ),
        );
      const controls = node("div");
      controls.className = "actions";
      button(controls, "View complete history", () => showHistory(e));
      if (me.actor.local)
        button(controls, "Amend particulars", async () => {
          if (pending)
            throw Error(
              "Resolve the pending submission before starting another amendment.",
            );
          amending = e;
          const form = $("employeeForm");
          for (const field of fields)
            form.elements[field].value = e.details[field] || "";
          form.elements.employeeNumber.value = e.employee_number;
          form.elements.employeeNumber.readOnly = true;
          form.elements.reason.value = "";
          form.elements.evidence.value = "";
          $("formTitle").textContent =
            "Amend particulars · " + e.details.fullName;
          $("appointment").scrollIntoView({ behavior: "smooth" });
        });
      if (me.actor.local && ["ENDED", "CANCELLED"].includes(e.status))
        button(controls, "Record a new employment contract", async () => {
          if (pending) throw Error("Resolve the pending submission first.");
          amending = { ...e, rehire: true };
          const form = $("employeeForm");
          for (const field of fields)
            form.elements[field].value = e.details[field] || "";
          form.elements.employeeNumber.value = e.employee_number;
          form.elements.employeeNumber.readOnly = true;
          form.elements.startDate.value = "";
          form.elements.contractReference.value = "";
          form.elements.reason.value = "";
          form.elements.evidence.value = "";
          $("formTitle").textContent = "Rehire · " + e.details.fullName;
          $("appointment").scrollIntoView({ behavior: "smooth" });
        });
      n.append(controls);
    }
    if (!$("employeeList").children.length)
      $("employeeList").append(
        node(
          "p",
          q
            ? "No matching employees."
            : "No employees have been recorded for this company.",
        ),
      );
  }
  async function load() {
    if (busy) return;
    busy = true;
    try {
      me = await api("/me");
      const inbox = await api("/inbox");
      $("globalInbox").replaceChildren();
      for (const item of inbox.items) {
        const p = node(
          "p",
          item.company_name +
            " · " +
            item.employee_name +
            " · " +
            label(item.action) +
            " · " +
            label(item.stage) +
            " ",
        );
        const a = node("a", "Open reporting event");
        a.href =
          "company-employment.html?company=" + item.company_id + "#reporting";
        p.append(a);
        $("globalInbox").append(p);
      }
      if (!inbox.items.length)
        $("globalInbox").append(
          node("p", "No pending reporting steps for your current authority."),
        );
      const selected = company();
      if (!me.companies.some((c) => c.company_id === selected))
        throw Error("The selected company is outside your current access.");
      data = await api(base() + "/register");
      $("companyTitle").textContent =
        me.companies.find((c) => c.company_id === selected).name +
        " · Employee register";
      $("employeeCount").textContent = data.employees.length;
      $("activeCount").textContent = data.employees.filter(
        (e) => e.status === "ACTIVE",
      ).length;
      $("pendingCount").textContent = data.notifications.filter(
        (n) => n.status === "PENDING" && n.stage === me.actor.stage,
      ).length;
      $("employeeHistory").replaceChildren();
      $("reportList").replaceChildren();
      const latest = new Map(data.employees.map((e) => [e.id, e.version]));
      const events = (data.currentEvents || data.events).filter(
        (ev) => ev.version === latest.get(ev.employee_id),
      );
      events.sort(
        (a, b) =>
          Number(
            data.notifications.some(
              (n) =>
                n.event_id === b.id &&
                n.stage === me.actor.stage &&
                n.status === "PENDING",
            ),
          ) -
          Number(
            data.notifications.some(
              (n) =>
                n.event_id === a.id &&
                n.stage === me.actor.stage &&
                n.status === "PENDING",
            ),
          ),
      );
      for (const ev of events)
        reporting($("reportList"), ev, data.notifications);
      if (!events.length)
        $("reportList").append(node("p", "No employment events to report."));
      $("changeEmployee").replaceChildren(
        ...data.employees
          .filter((e) => !["ENDED", "CANCELLED"].includes(e.status))
          .map(
            (e) =>
              new Option(e.details.fullName + " · " + e.employee_number, e.id),
          ),
      );
      $("auditList").replaceChildren(
        ...data.history.map((e) =>
          node(
            "p",
            new Date(e.created_at).toLocaleString() +
              " · " +
              label(e.action) +
              " · " +
              e.actor,
          ),
        ),
      );
      renderEmployees();
      msg("Employment register refreshed.");
    } finally {
      busy = false;
    }
  }
  async function submit(form, payload, path) {
    const b = form.querySelector("button");
    b.disabled = true;
    try {
      if (!pending) pending = { company: company(), path, payload };
      if (pending.company !== company() || pending.path !== path)
        throw Error(
          "Return to the original company and submission to retry the pending request.",
        );
      await api(pending.path, pending.payload);
      pending = null;
      form.reset();
      resetAppointment();
      await load();
      msg("Saved permanently and sent through the reporting channel.");
    } catch (e) {
      if ([400, 401, 403, 409, 415].includes(e.status)) pending = null;
      throw e;
    } finally {
      b.disabled = false;
    }
  }
  $("employeeForm").onsubmit = (e) => {
    e.preventDefault();
    act(async () => {
      const f = Object.fromEntries(new FormData(e.target)),
        details = {};
      for (const field of fields) if (f[field]) details[field] = f[field];
      const payload = amending
        ? {
            requestId: crypto.randomUUID(),
            version: amending.version,
            action: amending.rehire ? "REHIRED" : "AMENDED",
            effectiveDate: amending.rehire
              ? details.startDate
              : new Date().toLocaleDateString("en-CA", {
                  timeZone: "Africa/Harare",
                }),
            details,
            reason: f.reason,
            evidence: f.evidence,
          }
        : {
            requestId: crypto.randomUUID(),
            employeeNumber: f.employeeNumber,
            details,
            reason: f.reason,
            evidence: f.evidence,
          };
      await submit(
        e.target,
        payload,
        amending
          ? base() + "/employees/" + amending.id + "/events"
          : base() + "/employees",
      );
    });
  };
  $("changeForm").onsubmit = (e) => {
    e.preventDefault();
    act(async () => {
      const f = Object.fromEntries(new FormData(e.target)),
        employee = data.employees.find((v) => v.id === f.employeeId);
      if (!employee) throw Error("Choose an employee.");
      delete f.employeeId;
      await submit(
        e.target,
        { ...f, requestId: crypto.randomUUID(), version: employee.version },
        base() + "/employees/" + employee.id + "/events",
      );
    });
  };
  $("cancelAmendment").onclick = () => {
    if (!pending) resetAppointment();
    else
      msg(
        "Retry the pending submission before starting another appointment.",
        true,
      );
  };
  $("employeeForm").elements.employmentType.onchange = (e) =>
    ($("employeeForm").elements.contractEndDate.required =
      e.target.value === "FIXED_TERM");
  $("search").oninput = () => {
    if (data) renderEmployees();
  };
  $("refresh").onclick = () => act(load);
  $("companySelect").onchange = () =>
    act(async () => {
      if (pending) {
        $("companySelect").value = pending.company;
        throw Error("Retry the pending submission before switching company.");
      }
      resetAppointment();
      await load();
    });
  $("logout").onclick = () =>
    act(async () => {
      const r = await fetch("/api/company-offices/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!r.ok) throw Error("Unable to sign out.");
      clear();
      location.replace("company-office.html");
    });
  $("export").onclick = () => {
    const cell = (v) => {
      let s = String(v ?? "");
      if (/^\s*[=+@-]/.test(s)) s = "'" + s;
      return '"' + s.replaceAll('"', '""') + '"';
    };
    const rows = [
      [
        "Employee number",
        "Name",
        "Job title",
        "Department",
        "Type",
        "Start date",
        "Contract end",
        "Status",
        "Supervisor",
        "Contract reference",
      ],
      ...data.employees.map((e) => [
        e.employee_number,
        e.details.fullName,
        e.details.jobTitle,
        e.details.department,
        e.details.employmentType,
        e.details.startDate,
        e.details.contractEndDate,
        e.status,
        e.details.supervisor,
        e.details.contractReference,
      ]),
    ];
    const url = URL.createObjectURL(
      new Blob([rows.map((r) => r.map(cell).join(",")).join("\r\n")], {
        type: "text/csv;charset=utf-8",
      }),
    );
    const a = node("a");
    a.href = url;
    a.download = "company-employment-register.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  window.addEventListener("pagehide", () => {
    clear();
    pending = null;
    data = null;
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
  act(async () => {
    me = await api("/me");
    $("content").hidden = false;
    $("identity").textContent =
      me.actor.name +
      " · " +
      (me.actor.local
        ? "Company Management"
        : me.actor.founder
          ? "Founder oversight"
          : me.actor.central
            ? "Central Companies Management"
            : me.actor.review
              ? "Trust Admin employment review"
              : "Employment oversight");
    $("adminReturn").hidden = me.actor.local;
    $("adminReturn").href = me.actor.founder ? "founder.html" : "admin.html";
    $("adminReturn").textContent = me.actor.founder
      ? "Founder platform"
      : "Trust Admin";
    $("logout").hidden = !me.actor.local;
    $("appointment").hidden = !me.actor.local;
    $("changes").hidden = !me.actor.local;
    $("companySelect").replaceChildren(
      ...me.companies.map((c) => new Option(c.name, c.company_id)),
    );
    const selected = new URLSearchParams(location.search).get("company");
    if (me.companies.some((c) => c.company_id === selected))
      $("companySelect").value = selected;
    if (me.companies.length) await load();
    else
      msg(
        "No active companies are available. Open Company Offices to initialise the official company catalogue.",
      );
  });
})();
