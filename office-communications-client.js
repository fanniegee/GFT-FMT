(() => {
  "use strict";
  const $ = (id) => document.getElementById(id),
    node = (tag, text) => {
      const n = document.createElement(tag);
      if (text !== undefined) n.textContent = text;
      return n;
    };
  const contexts = ["trust", "company", "clinic", "tv", "spotlight", "library"],
    params = new URLSearchParams(location.search),
    context = params.get("office") || "trust";
  let me,
    cases = [],
    detail = null,
    nextOffset = null,
    pending = null,
    replyPending = null;
  const root = ["tv", "spotlight", "library"].includes(context)
    ? "/api/staff-admin/" + context + "/office-messages"
    : "/api/office-messages/" + context;
  const departmentDashboards = {
    tv: "tv-super-admin.html",
    spotlight: "spotlight-super-admin.html",
    library: "library-super-admin.html",
  };
  const signIn = {
    trust: "admin.html",
    company: "company-office.html",
    clinic: "clinic-staff.html",
    tv: "staff-admin.html?department=tv",
    spotlight: "staff-admin.html?department=spotlight",
    library: "staff-admin.html?department=library",
  };
  const departmentLocked = params.get("locked") === "1" && Boolean(departmentDashboards[context]);
  const label = (v) =>
    v
      .replaceAll("_", " ")
      .toLowerCase()
      .replace(/^./, (c) => c.toUpperCase());
  const message = (text, error = false) => {
    $("status").textContent = text;
    $("status").classList.toggle("error", error);
  };
  async function api(path = "", body) {
    const r = await fetch(root + path, {
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {},
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
    const v = await r.json();
    if (!r.ok || !v.ok) {
      if ([401, 403].includes(r.status)) {
        $("workspace").hidden = true;
        clear();
      }
      throw Object.assign(
        Error(v.error || "Unable to complete this office action."),
        { status: r.status },
      );
    }
    return v;
  }
  async function act(fn) {
    try {
      await fn();
    } catch (e) {
      message(e.message, true);
    }
  }
  function clear() {
    for (const id of ["caseList", "posts", "routes", "events", "caseActions"])
      $(id).replaceChildren();
    document.querySelectorAll("form").forEach((f) => f.reset());
    detail = null;
    cases = [];
  }
  function card(parent, title, status) {
    const n = node("article");
    n.className = "record";
    n.append(node("h3", title));
    if (status) {
      const b = node("span", label(status));
      b.className = "badge";
      n.append(b);
    }
    parent.append(n);
    return n;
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
  function render() {
    const q = $("search").value.trim().toLowerCase(),
      filter = $("filter").value;
    $("caseList").replaceChildren();
    for (const t of cases.filter(
      (t) =>
        (!q ||
          [t.subject, t.id, t.creator.name, t.creator.office, t.target_label]
            .join(" ")
            .toLowerCase()
            .includes(q)) &&
        (filter === "ALL" ||
          (filter === "INCOMING" && t.canManage && t.status !== "CLOSED") ||
          (filter === "MINE" && t.mine) ||
          (filter === "UNREAD" && t.unread) ||
          (filter === "CLOSED" && t.status === "CLOSED")),
    )) {
      const n = card($("caseList"), t.subject, t.status);
      n.append(
        node(
          "p",
          label(t.category) +
            " · " +
            label(t.priority) +
            (t.unread ? " · Unread" : ""),
        ),
        node("p", "From " + t.creator.name + " · " + t.creator.office),
        node("p", "Currently with " + t.target_label),
        node("small", "Case " + t.id),
      );
      button(n, "Open conversation", () => open(t.id));
    }
    if (!$("caseList").children.length)
      $("caseList").append(node("p", "No cases match this view."));
    $("caseCount").textContent = cases.length;
    $("openCount").textContent = cases.filter(
      (t) => t.status !== "CLOSED",
    ).length;
    $("loadMore").hidden = nextOffset === null;
  }
  async function inbox(more = false) {
    const offset = more ? nextOffset : 0;
    const result = await api(
      "/tickets?offset=" +
        offset +
        ($("oversight").checked ? "&oversight=1" : "") +
        (params.get("company")
          ? "&company=" + encodeURIComponent(params.get("company"))
          : "") +
        (params.get("line")
          ? "&line=" + encodeURIComponent(params.get("line"))
          : ""),
    );
    cases = more
      ? [
          ...new Map(
            [...cases, ...result.tickets].map((t) => [t.id, t]),
          ).values(),
        ]
      : result.tickets;
    nextOffset = result.nextOffset;
    me = await api("/me");
    $("unreadCount").textContent = me.unread;
    render();
  }
  async function open(id) {
    if (replyPending && replyPending.id !== id)
      throw Error(
        "Retry the pending reply in its original case before switching conversations.",
      );
    if (
      detail &&
      detail.ticket.id !== id &&
      $("replyForm").elements.body.value.trim()
    ) {
      if (!confirm("Discard the unsent reply before opening another case?"))
        return;
      $("replyForm").reset();
    }
    detail = await api("/tickets/" + encodeURIComponent(id));
    $("conversation").hidden = false;
    $("caseTitle").textContent = detail.ticket.subject;
    $("caseMeta").textContent =
      "Case " +
      id +
      " · " +
      label(detail.ticket.category) +
      " · " +
      label(detail.ticket.status) +
      " · Currently with " +
      detail.ticket.target_label;
    $("posts").replaceChildren();
    for (const p of detail.posts) {
      const n = card($("posts"), p.actor.name + " · " + p.actor.office);
      n.append(
        node("small", new Date(p.created_at).toLocaleString()),
        node("p", p.body),
      );
      if (p.reference) n.append(node("p", "Reference: " + p.reference));
    }
    $("routes").replaceChildren();
    for (const r of detail.routes)
      $("routes").append(
        node(
          "p",
          r.step +
            1 +
            ". " +
            r.to_label +
            " · " +
            r.reason +
            " · " +
            r.actor.name,
        ),
      );
    $("events").replaceChildren(
      ...detail.events.map((e) =>
        node(
          "p",
          new Date(e.created_at).toLocaleString() +
            " · " +
            e.actor.name +
            " · " +
            label(e.action) +
            (e.details.reason ? " · " + e.details.reason : ""),
        ),
      ),
    );
    $("replyForm").hidden = detail.ticket.status === "CLOSED";
    $("caseActions").replaceChildren();
    if (detail.canEscalate && detail.ticket.status !== "CLOSED")
      button(
        $("caseActions"),
        "Escalate to my supervising office",
        async () => {
          const reason = prompt(
            "Explain why the case needs your supervising office (at least five characters):",
          );
          if (!reason) return;
          await api("/tickets/" + id + "/escalate", {
            requestId: crypto.randomUUID(),
            version: detail.ticket.version,
            reason,
          });
          await inbox();
          await open(id);
        },
      );
    if (
      me.actor.founder &&
      !["CENTRAL", "FOUNDER"].includes(detail.ticket.current_target) &&
      detail.ticket.status !== "CLOSED"
    )
      button($("caseActions"), "Bring to Main Admin & Founder", async () => {
        const reason = prompt(
          "Record why Founder central-routing intervention is needed:",
        );
        if (!reason) return;
        const id = detail.ticket.id;
        await api("/tickets/" + id + "/recover", {
          requestId: crypto.randomUUID(),
          version: detail.ticket.version,
          reason,
        });
        await inbox();
        await open(id);
      });
    const statuses =
      detail.ticket.status === "CLOSED" && (detail.mine || detail.canManage)
        ? ["OPEN"]
        : detail.ticket.status !== "CLOSED"
          ? detail.canManage && !detail.mine
            ? ["IN_PROGRESS", "ANSWERED", "CLOSED"]
            : detail.mine
              ? ["CLOSED"]
              : []
          : [];
    for (const status of statuses.filter((s) => s !== detail.ticket.status))
      button(
        $("caseActions"),
        status === "OPEN" ? "Reopen" : label(status),
        async () => {
          const reason = prompt(
            "Record the response or reason for this status (at least five characters):",
          );
          if (!reason) return;
          await api("/tickets/" + id + "/status", {
            requestId: crypto.randomUUID(),
            version: detail.ticket.version,
            status,
            reason,
          });
          await inbox();
          await open(id);
        },
      );
    history.replaceState(
      null,
      "",
      location.pathname +
        "?" +
        new URLSearchParams({
          office: context,
          case: id,
          ...(params.get("company") ? { company: params.get("company") } : {}),
          ...(params.get("line") ? { line: params.get("line") } : {}),
        }).toString(),
    );
    me = await api("/me");
    $("unreadCount").textContent = me.unread;
    const record = cases.find((t) => t.id === id);
    if (record) record.unread = false;
    render();
    $("conversation").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  $("composeForm").onsubmit = (e) => {
    e.preventDefault();
    act(async () => {
      $("send").disabled = true;
      $("officeSelect").disabled = true;
      try {
        if (
          params.get("company") &&
          me.canContactCompanies &&
          !$("companyRecipient").value
        )
          throw Error(
            "An active company officer must be selected before sending from this company view.",
          );
        pending ??= {
          requestId: crypto.randomUUID(),
          ...Object.fromEntries(new FormData(e.target)),
        };
        if (!pending.recipientId) delete pending.recipientId;
        const recipientId = pending.recipientId || "";
        const result = await api("/tickets", pending);
        pending = null;
        e.target.reset();
        $("companyRecipient").value = recipientId;
        $("companyRecipient").dispatchEvent(new Event("change"));
        await inbox();
        await open(result.id);
        message(
          "Case recorded and delivered to the selected office. Replies and escalation stay in this conversation.",
        );
      } catch (e) {
        if ([400, 401, 403, 409, 415].includes(e.status)) pending = null;
        throw e;
      } finally {
        $("send").disabled = false;
        $("officeSelect").disabled = false;
      }
    });
  };
  $("replyForm").onsubmit = (e) => {
    e.preventDefault();
    act(async () => {
      if (!detail) return;
      $("replyButton").disabled = true;
      try {
        if (!replyPending)
          replyPending = {
            id: detail.ticket.id,
            body: {
              requestId: crypto.randomUUID(),
              ...Object.fromEntries(new FormData(e.target)),
            },
          };
        if (replyPending.id !== detail.ticket.id)
          throw Error("Retry the pending reply in its original case.");
        const id = replyPending.id;
        await api("/tickets/" + id + "/replies", replyPending.body);
        replyPending = null;
        e.target.reset();
        await inbox();
        await open(id);
        message("Reply saved to the shared case conversation.");
      } catch (e) {
        if ([400, 401, 403, 409, 415].includes(e.status)) replyPending = null;
        throw e;
      } finally {
        $("replyButton").disabled = false;
      }
    });
  };
  $("search").oninput = render;
  $("filter").onchange = render;
  $("oversight").onchange = () => act(() => inbox());
  $("refresh").onclick = () =>
    act(async () => {
      await inbox();
      if (detail) await open(detail.ticket.id);
      message("Inbox refreshed.");
    });
  $("loadMore").onclick = () => act(() => inbox(true));
  $("officeSelect").value = context;
  if (departmentLocked) {
    $("officeSelect").closest("label").hidden = true;
    $("officeSelect").disabled = true;
    $("returnLink").href = departmentDashboards[context];
    $("returnLink").textContent = "Back to " + ({tv:"GFT.TV",spotlight:"Spotlight Studio",library:"Guvaza Library"}[context]) + " Super Admin";
    $("signInLink").hidden = true;
  }
  $("officeSelect").onchange = () => {
    if (departmentLocked) return;
    if (pending || replyPending) {
      $("officeSelect").value = context;
      message("Retry the pending submission before switching office.", true);
      return;
    }
    location.replace(location.pathname + "?office=" + $("officeSelect").value);
  };
  $("signInLink").href = signIn[context] || "admin.html";
  $("returnLink").href = signIn[context] || "admin.html";
  window.addEventListener("pagehide", () => {
    clear();
    pending = null;
    replyPending = null;
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
  act(async () => {
    if (!contexts.includes(context))
      throw Error("Choose a valid office environment.");
    me = await api("/me");
    $("workspace").hidden = false;
    $("roleInboxGuide").textContent = me.actor.founder
      ? "Your inbox receives submissions from Trust admins, including Trust Super Admin, and cases escalated through the office hierarchy. Open a conversation to review it, reply and address it."
      : me.actor.central
        ? "As Trust Super Admin, you receive submissions from other Trust admins and cases escalated to central review. Your own submissions go to Founder only."
        : context === "trust"
          ? "Your inbox contains your own submissions and queries from offices you supervise. You can reply or escalate received cases. Where Send to is available, select an active company officer in your own reporting line to start a company conversation. Leave My supervising office selected to send upward to Founder and Trust Super Admin."
          : "Your inbox contains your submissions and cases sent to you, including conversations started by your supervising Trust office. Reply within the same case to keep its history together. Your submissions go to " +
            me.destination.label +
            ". Open your sent case to read replies and follow its escalation history.";
    $("founderInboxGuide").hidden = !me.actor.founder;

    $("composeForm").closest("section").hidden = me.actor.founder;
    $("identity").textContent = me.actor.name + " · " + me.actor.office;
    $("destination").textContent =
      "Your submissions go to: " + me.destination.label;
    $("routingIssue").hidden = !me.destination.issue;
    $("routingIssue").textContent = me.destination.issue;
    $("oversightLabel").hidden = !me.actor.founder;
    if (me.actor.founder) {
      $("returnLink").href = "founder.html";
      $("signInLink").href = "founder.html";
    }
    if (context === "trust" && me.canContactCompanies) {
      const { recipients } = await api("/company-recipients");
      $("companyRecipientLabel").hidden = false;
      $("companyRecipient").disabled = false;
      $("companyRecipient").options[0].textContent =
        "My supervising office · " + me.destination.label;
      if (params.get("company")) {
        $("companyRecipient").options[0].textContent =
          "Choose an active officer for this company";
        $("companyRecipient").options[0].disabled = true;
      }
      const availableRecipients = recipients.filter(
        (r) =>
          !params.get("company") ||
          (r.company_id === params.get("company") &&
            (!params.get("line") || r.line === params.get("line"))),
      );
      for (const recipient of availableRecipients)
        $("companyRecipient").add(
          new Option(
            recipient.company_name +
              " · " +
              recipient.line +
              " · " +
              recipient.name,
            recipient.id,
          ),
        );
      const selected = availableRecipients.find(
        (r) =>
          r.company_id === params.get("company") &&
          (!params.get("line") || r.line === params.get("line")),
      );
      if (selected) $("companyRecipient").value = selected.id;
      const destination = () => {
        const down = Boolean($("companyRecipient").value);
        if (params.get("company")) $("send").disabled = !down;
        $("send").textContent = down
          ? "Send to selected company office"
          : "Submit to my supervising office";
        $("destination").textContent =
          "This submission goes to: " +
          $("companyRecipient").selectedOptions[0].textContent;
      };
      $("companyRecipient").onchange = () => {
        if (pending) {
          $("companyRecipient").value = pending.recipientId || "";
          message(
            "Retry the pending submission before changing recipient.",
            true,
          );
          return;
        }
        destination();
      };
      destination();
      if (params.get("company") && !selected) {
        $("routingIssue").hidden = false;
        $("routingIssue").textContent =
          "No active, accepted officer you supervise is available for this company and office line. Create or activate the correct company-office invitation first. Use View all office cases to submit a separate query upward.";
      }
    }
    if (params.get("company")) {
      $("companyCaseScope").hidden = false;
      $("companyCaseScope").textContent =
        "Showing conversations linked to the selected company" +
        (params.get("line") ? " · " + label(params.get("line")) : "") +
        ". Unread count covers your full office inbox. ";
      const all = node("a", "View all office cases");
      all.href = location.pathname + "?office=" + context;
      $("companyCaseScope").append(all);
    }
    await inbox();
    if (params.get("case")) await open(params.get("case"));
    message("Office communications ready.");
  });
})();
