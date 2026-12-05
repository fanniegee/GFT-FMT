(() => {
  "use strict";
  const $ = (id) => document.getElementById(id),
    node = (tag, value) => {
      const n = document.createElement(tag);
      if (value !== undefined) n.textContent = value;
      return n;
    };
  let context,
    workspace,
    requestId = null,
    pendingRecord = null;
  const params = new URLSearchParams(location.search),
    invitation = new URLSearchParams(location.hash.slice(1)).get("invite");
  if (invitation)
    history.replaceState(null, "", location.pathname + location.search);
  const message = (value, error = false) => {
    $("status").textContent = value;
    $("status").classList.toggle("error", error);
  };
  async function api(path = "", body) {
    const r = await fetch("/api/company-offices" + path, {
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {},
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
    const v = await r.json();
    if (r.status === 401) {
      $("workspace").hidden = true;
      $("auth").hidden = false;
      for (const id of [
        "staffList",
        "taskList",
        "recordList",
        "auditList",
        "walletList",
        "ledgerList",
      ])
        $(id).replaceChildren();
    }
    if (!r.ok || !v.ok)
      throw Object.assign(Error(v.error || "Unable to complete this action."), {
        status: r.status,
      });
    return v;
  }
  async function action(fn) {
    try {
      await fn();
    } catch (e) {
      message(e.message, true);
    }
  }
  const cid = () => $("companySelect").value,
    line = () => $("lineSelect").value;
  const path = () => "/companies/" + encodeURIComponent(cid());
  function options(select, rows, value, label) {
    select.replaceChildren(...rows.map((r) => new Option(label(r), value(r))));
  }
  const label = (v) =>
    v
      .replaceAll("_", " ")
      .toLowerCase()
      .replace(/^./, (c) => c.toUpperCase());
  function button(parent, title, fn) {
    const b = node("button", title);
    b.type = "button";
    b.onclick = () =>
      action(async () => {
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
    if (status) {
      const badge = node("span", label(status));
      badge.className = "badge";
      n.append(badge);
    }
    parent.append(n);
    return n;
  }
  const deliveryReasons={EMAIL_CONFIGURATION:'The server email sender is not configured.',WHATSAPP_CONFIGURATION:'Automatic WhatsApp sending needs the business sender and approved invitation template configured.',SENDER_TEST_MODE:'The email sender is a testing address; configure a verified Trust sending domain.',SENDER_DOMAIN_UNVERIFIED:'The email provider has not verified the sending domain.',PROVIDER_CREDENTIALS:'The provider credential is invalid, inactive or restricted.',PROVIDER_QUOTA:'The provider sending allowance is exhausted.',PROVIDER_RATE_LIMIT:'The provider rate limit was reached; wait before reissuing.',RECIPIENT_INVALID:'Check the recipient address or full international phone number.',WHATSAPP_RECIPIENT_NOT_ENABLED:'The number is not enabled for this WhatsApp trial or sandbox sender.',WHATSAPP_TEMPLATE:'The WhatsApp invitation template needs approval or correction.',PROVIDER_REJECTED:'The sending provider rejected the request.',PROVIDER_TIMEOUT:'The provider did not respond in time. Receipt is unknown; do not assume no message was sent.',PROVIDER_RESPONSE_UNKNOWN:'Provider acceptance could not be confirmed.'};
  function renderDelivery(parent,delivery){
    for(const [channel,title] of [['email','Email'],['whatsapp','WhatsApp']]){
      const item=delivery?.[channel],labels={ACCEPTED:'accepted by the sending service; inbox receipt is not confirmed',FAILED:'failed',UNCONFIRMED:'sending outcome unknown',NOT_CONFIGURED:'automatic sending not configured',NOT_REQUESTED:'no WhatsApp number saved'};
      const p=node('p',title+': '+(labels[item?.status]||'no recorded sending result')+'. '+(deliveryReasons[item?.reason]||''));p.className='invitation-delivery-status';parent.append(p);
    }
    if(delivery?.attemptedAt)parent.append(node('small','Last sending attempt: '+new Date(delivery.attemptedAt).toLocaleString()));
  }
  function invitationLink(v) {
    const a = node("a", "Open invitation");
    a.href = new URL(v.acceptPath, location.origin).href;
    $("inviteResult").replaceChildren(
      node(
        "p",
        "Share this invitation privately with the named staff member. It expires in 48 hours.",
      ),
      a,
    );
    const input = node("input");
    input.readOnly = true;
    input.value = a.href;
    input.setAttribute("aria-label", "Private invitation link");
    $("inviteResult").append(input);
    renderDelivery($("inviteResult"),v.delivery);
    if(!['email','whatsapp'].some(channel=>v.delivery?.[channel]?.status==='ACCEPTED')){
      const warning=node('p','Invitation saved, but automatic delivery has not completed. Use an addressed message below, or correct the contact details and reissue.');warning.className='error';$("inviteResult").append(warning);
    }
    if(v.recipient){
      const text=`Hello ${v.recipient.name}, accept your private GFT company office invitation within 48 hours and create your own password: ${a.href}`;
      const drafts=[['Open addressed email draft','mailto:'+encodeURIComponent(v.recipient.email)+'?subject='+encodeURIComponent('GFT company office invitation')+'&body='+encodeURIComponent(text)]];
      if(v.recipient.phone)drafts.push(['Open addressed WhatsApp message','https://wa.me/'+v.recipient.phone.replace(/\D/g,'')+'?text='+encodeURIComponent(text)]);
      for(const [title,url] of drafts){const link=node('a',title);link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.style.cssText='display:inline-block;margin:10px';$("inviteResult").append(link);}
      $("inviteResult").append(node('p','Draft buttons require you to press Send. Use them if automatic sending is unavailable. Reissuing replaces the previous link.'));
    }
  }
  function describeOffice(selectedLine){
    const descriptions={MANAGEMENT:['Companies Management','Appoint company managers, assign operational tasks and review company operations and employment reports. Company managers manage general employee access through General employees.'],ACCOUNTING:['Accounting Office','Appoint company accountants and review invoices, receipts, expenses, balanced journals, reconciliations and monthly contribution reports. General employee invitations remain with management.'],FINANCE:['Finance Office','Appoint company finance officers and review budgets, cash forecasts, funding reports and payment requests. Founder authorisation and confirmed settlement remain distinct; general employees are invited by management.']};
    const info=descriptions[selectedLine];if(!info)return;
    $('companyCommunicationGuide').hidden=Boolean(context?.actor?.central);
    const supervisors={MANAGEMENT:'Trust Companies Management',ACCOUNTING:'the Trust Accountant',FINANCE:'Trust Finance'};
    $('companySupervisorGuide').textContent='Your '+descriptions[selectedLine][0]+' reports to '+supervisors[selectedLine]+'. Suggestions and queries go first to your recorded supervising Trust officer; that office can reply or escalate the same case to Founder and Trust Super Admin.';

    $('officeEyebrow').textContent=context?.actor?.central?'CENTRAL TRUST '+info[0].toUpperCase():'COMPANY '+info[0].toUpperCase();
    $('officePurpose').textContent=context?.actor?.central?info[1]:({MANAGEMENT:'Manage your company’s operations, employees, assigned work and operational reports. Invite general employees through General employees → Invite and manage.',ACCOUNTING:'Complete your company’s accounting assignments, source-backed records, reconciliations and monthly reports for the Trust Accountant. Your office does not invite other admins or general employees.',FINANCE:'Prepare your company’s budgets, forecasts, funding reports and payment requests for Trust Finance review. Your office does not invite other admins or general employees.'}[selectedLine]);
  }
  let workspaceLoad=null;
  function load(){
    if(workspaceLoad)return workspaceLoad;
    $('workspace').inert=true;$('workspace').setAttribute('aria-busy','true');
    workspaceLoad=loadWorkspace().finally(()=>{$('workspace').inert=false;$('workspace').removeAttribute('aria-busy');workspaceLoad=null;});
    return workspaceLoad;
  }
  async function loadWorkspace() {
    const company = context.companies.find((c) => c.company_id === cid());
    if (!company) {
      $("workspace").hidden = true;
      message("Connect an official company before opening its office.");
      return;
    }
    describeOffice(line());
    $('inviteCompanyHeading').textContent='Invite '+({MANAGEMENT:'a company manager',ACCOUNTING:'a company accountant',FINANCE:'a company finance officer'}[line()])+' for '+company.name;
    window.GFT_COMPANY_OFFICE_CONTEXT = { companyId: cid() };
    $("companyContributionContent").replaceChildren();
    $('employmentEntry').hidden=line()!=='MANAGEMENT';$('employmentEntry').querySelector('a').href='company-employment.html?company='+cid();
    $("officeTitle").textContent =
      company.name + " · " + context.lines[line()].title;
    document.documentElement.style.setProperty(
      "--accent",
      { MANAGEMENT: "#ad681b", ACCOUNTING: "#237766", FINANCE: "#6a4ba0" }[
        line()
      ],
    );
    workspace = await api(path() + "/workspace?line=" + line());
    $("teamCount").textContent = workspace.staff.filter(
      (s) => s.active && s.accepted,
    ).length;
    $("taskCount").textContent = workspace.tasks.filter(
      (t) => t.status !== "COMPLETED",
    ).length;
    $("recordCount").textContent = workspace.records.filter(
      (r) => r.status === "SUBMITTED",
    ).length;
    const central = context.actor.central,
      founder = context.actor.founder;
    $("inviteForm").hidden = !central || founder;
    $("taskForm").hidden = !central || founder;
    $("recordForm").hidden = central;
    $("recordTitle").textContent = context.lines[line()].title + " records";
    $("recordHelp").textContent =
      line() === "FINANCE"
        ? "Prepare budgets, cash forecasts and payment requests. Central Finance review precedes Founder authorisation. Authorisation does not represent settlement."
        : line() === "ACCOUNTING"
          ? "Submit source-backed accounting records and balanced journal proposals. Keep reconciliation evidence and monthly close reports linked to their source documents."
          : "Keep company operations, counterparties, purchasing, assets and staff plans organised for central review.";
    options($("recordKind"), context.lines[line()].kinds, (x) => x, label);
    $("recordKind").dispatchEvent(new Event("change"));
    $("storeManagement").hidden = !(
      company.public_id === "2" &&
      line() === "MANAGEMENT" &&
      !central
    );
    if(central){
      let readiness={readiness:null};try{readiness=await api('/invitation-delivery');}catch(error){if(error.status===401)throw error;}
      let panel=document.getElementById('invitationDeliveryHelp');if(!panel){panel=node('div');panel.id='invitationDeliveryHelp';$('inviteForm').before(panel);}
      panel.replaceChildren();panel.hidden=false;
      if(readiness.readiness){for(const [channel,title] of [['email','Email'],['whatsapp','WhatsApp']]){const info=readiness.readiness[channel];panel.append(node('p',title+' automatic sending: '+(info?.configured&&!info?.reason?'configured (delivery still depends on the provider)':deliveryReasons[info?.reason]||'not confirmed')));}}
      panel.append(node('p','A saved invitation is not a delivered message. Check the sending results below each pending staff account. Addressed email and WhatsApp buttons open a draft: you must press Send. Reissuing cancels the previous link.'));
    }else document.getElementById('invitationDeliveryHelp')?.remove();
    $("staffList").replaceChildren();
    for (const s of workspace.staff) {
      const n = card(
        $("staffList"),
        s.name,
        s.active ? (s.accepted ? "ACTIVE" : "INVITED") : "SUSPENDED",
      );
      n.append(node("p", s.email));
      if(central&&!s.accepted){
        if(s.phone)n.append(node('p','WhatsApp: '+s.phone));
        renderDelivery(n,s.invitation_delivery);
        if(s.invite_expires)n.append(node('p',(s.invite_expired?'Expired: ':'Expires: ')+new Date(s.invite_expires).toLocaleString()));
      }
      if (central) {
        const controls = node("div");
        controls.className = "actions";
        button(
          controls,
          s.active ? "Suspend access" : "Restore access",
          async () => {
            await api(path() + "/staff/" + s.id, {
              line: line(),
              active: !s.active,
            });
            await load();
          },
        );
        if (!founder && s.active && s.accepted)
          button(controls, "Reset staff password", async () => {
            if (
              confirm(
                "End this staff member’s sessions and issue a new password invitation?",
              )
            )
              invitationLink(
                await api(path() + "/staff/" + s.id + "/reset-password", {
                  line: line(),
                }),
              );
          });
        if (!founder && s.active && !s.accepted){
          const reissue=async contacts=>{
            if(!confirm('Create a fresh 48-hour invitation? The previous invitation link will stop working.'))return;
            const result=await api(path()+'/staff/'+s.id+'/reinvite',{line:line(),...contacts});
            invitationLink(result);await load();$('inviteResult').scrollIntoView({behavior:'smooth',block:'center'});
          };
          button(controls,'Reissue and send invitation',()=>reissue({}));
          button(controls,'Correct contact and reissue',async()=>{
            const email=prompt('Recipient email address:',s.email);if(email===null)return;
            const phone=prompt('WhatsApp number with country code, or leave blank for email only:',s.phone||'');if(phone===null)return;
            await reissue({email:email.trim(),phone:phone.trim()});
          });
        }
        n.append(controls);
      }
    }
    if (!workspace.staff.length)
      $("staffList").append(
        node(
          "p",
          "The office exists and is awaiting its first staff invitation.",
        ),
      );
    options(
      $("taskAssignee"),
      workspace.staff.filter((s) => s.active),
      (s) => s.id,
      (s) => s.name,
    );
    $("taskList").replaceChildren();
    for (const t of workspace.tasks) {
      const n = card($("taskList"), t.title, t.status);
      n.append(
        node(
          "p",
          "Due " +
            String(t.due_date).slice(0, 10) +
            " · " +
            (workspace.staff.find((s) => s.id === t.assignee)?.name ||
              t.assignee),
        ),
        node("p", t.instructions),
      );
      if (t.response) n.append(node("p", "Response: " + t.response));
      const transitions = central
        ? founder
          ? []
          : t.status === "SUBMITTED"
            ? ["COMPLETED", "RETURNED"]
            : []
        : t.assignee === context.actor.id
          ? {
              OPEN: ["IN_PROGRESS", "SUBMITTED"],
              RETURNED: ["IN_PROGRESS", "SUBMITTED"],
              IN_PROGRESS: ["SUBMITTED"],
            }[t.status] || []
          : [];
      const controls = node("div");
      controls.className = "actions";
      for (const to of transitions)
        button(controls, label(to), async () => {
          const response = prompt("Work completed / response / review note:");
          if (!response) return;
          await api(path() + "/tasks/" + t.id, {
            line: line(),
            from: t.status,
            to,
            response,
          });
          await load();
        });
      n.append(controls);
    }
    if (!workspace.tasks.length)
      $("taskList").append(node("p", "No tasks assigned yet."));
    $("recordList").replaceChildren();
    for (const r of workspace.records) {
      const n = card(
        $("recordList"),
        label(r.kind) + " · " + r.title,
        r.status,
      );
      n.append(
        node("p", "Record ID: " + r.id),
        node(
          "p",
          r.details.date +
            " · " +
            r.details.reference +
            (r.amount ? " · " + r.currency + " " + r.amount : ""),
        ),
        node("p", r.details.notes),
        node("p", "Source: " + r.details.evidence),
      );
      if (r.details.counterparty)
        n.append(node("p", "Counterparty: " + r.details.counterparty));
      if (r.details.relatedRecordId)
        n.append(node("p", "Related record: " + r.details.relatedRecordId));
      if (r.details.lines)
        n.append(
          node(
            "pre",
            r.details.lines
              .map(
                (l) =>
                  l.account + " · Debit " + l.debit + " · Credit " + l.credit,
              )
              .join("\n"),
          ),
        );
      if (r.review_note) n.append(node("p", "Review: " + r.review_note));
      const controls = node("div");
      controls.className = "actions";
      let transitions = [];
      if (
        central &&
        r.status === "SUBMITTED" &&
        !(founder && r.kind === "PAYMENT_REQUEST")
      )
        transitions = ["REVIEWED", "RETURNED"];
      if (founder && r.kind === "PAYMENT_REQUEST" && r.status === "REVIEWED")
        transitions = ["AUTHORISED", "REJECTED"];
      for (const to of transitions)
        button(controls, label(to), async () => {
          const reason = prompt(
            "Reason and supporting reference (at least five characters):",
          );
          if (!reason) return;
          await api(path() + "/records/" + r.id + "/review", {
            line: line(),
            from: r.status,
            to,
            reason,
          });
          await load();
        });
      if(!central && r.status==='RETURNED' && r.created_by===context.actor.id){
        button(controls,'Correct and resubmit',async()=>{
          if(pendingRecord)throw Error('Complete or resolve your pending record submission before correcting another record.');
          const form=$('recordForm');form.reset();
          const values={kind:r.kind,title:r.title,currency:r.currency||'',amount:r.amount||'',date:r.details.date,reference:r.details.reference,evidence:r.details.evidence,notes:r.details.notes,counterparty:r.details.counterparty||'',relatedRecordId:r.id};
          for(const [name,value] of Object.entries(values))if(form.elements.namedItem(name))form.elements.namedItem(name).value=value;
          if(r.details.lines)form.elements.namedItem('journalLines').value=r.details.lines.map(v=>[v.account,v.debit,v.credit].join(',')).join('\n');
          $('recordKind').dispatchEvent(new Event('change'));requestId=null;
          form.scrollIntoView({behavior:'smooth',block:'start'});form.elements.namedItem('title').focus();
          message('Correct the returned record below, then submit it for a fresh review. The original record and review stay in the history.');
        });
      }
      n.append(controls);
    }
    if (!workspace.records.length)
      $("recordList").append(
        node("p", "No records submitted for this office."),
      );
    $("auditList").replaceChildren();
    for (const e of workspace.events) {
      const p = node(
        "p",
        new Date(e.created_at).toLocaleString() +
          " · " +
          label(e.action) +
          " · " +
          e.actor,
      );
      $("auditList").append(p);
    }
    if (!workspace.events.length)
      $("auditList").append(node("p", "No office audit events yet."));
    $("contributions").hidden = line() !== "ACCOUNTING";
    $("contributionRateForm").hidden = !founder;
    if (line() === "ACCOUNTING") {
      const settings = await api(path() + "/contribution-settings");
      $("contributionRate").textContent =
        settings.rate === null
          ? "Monthly contribution percentage is awaiting the Founder’s assignment."
          : "Designated monthly net profit contribution: " +
            settings.rate +
            "%";
    }
    $("profilePanel").hidden = line() !== "MANAGEMENT";
    if (!$("profilePanel").hidden) {$("profileForm").hidden=true;const link=document.createElement('a');link.href='companies-settings.html?company='+encodeURIComponent(company.public_id||'');link.textContent='Open Companies settings →';$("profileNote").replaceChildren(link);}
    $("ledgerPanel").hidden = !["ACCOUNTING", "FINANCE"].includes(line());
    if (!$("ledgerPanel").hidden) {
      const funds = await api(path() + "/ledger?line=" + line());
      $("walletList").replaceChildren();
      for (const w of funds.wallets)
        $("walletList").append(
          node(
            "p",
            w.currency +
              " · " +
              (w.balance === null ? "No ledger balance recorded" : w.balance) +
              " · Wallet " +
              w.wallet_id,
          ),
        );
      if (!funds.wallets.length)
        $("walletList").append(node("p", "No active company wallet assigned."));
      $("ledgerList").replaceChildren(
        ...funds.entries.map((e) =>
          node(
            "p",
            new Date(e.created_at).toLocaleDateString() +
              " · " +
              e.entry_type +
              " · " +
              e.currency +
              " " +
              e.amount +
              " · " +
              (e.reference || "No reference"),
          ),
        ),
      );
      if (!funds.entries.length)
        $("ledgerList").append(node("p", "No ledger entries recorded."));
      $("trialBalance").replaceChildren();
      if (line() === "ACCOUNTING") {
        const result = await api(path() + "/trial-balance");
        $("trialBalance").append(
          node("h3", "Reviewed office journal trial balance"),
          node(
            "p",
            "This report includes centrally reviewed company journals. It does not change wallet balances.",
          ),
        );
        for (const row of result.rows)
          $("trialBalance").append(
            node(
              "p",
              row.currency +
                " · " +
                row.account +
                " · Debit " +
                row.debit +
                " · Credit " +
                row.credit +
                " · Net " +
                row.net,
            ),
          );
        if (!result.rows.length)
          $("trialBalance").append(node("p", "No reviewed journals yet."));
      }
    }
    message("Workspace refreshed.");
  }
  function selectVerifiedOffice(office){
    if(!office?.companyId||!office?.line)return;
    $('loginCompany').value=office.companyId;$('loginLine').value=office.line;
    if(office.email)$('loginForm').elements.email.value=office.email;
    params.set('company',office.companyId);params.set('line',office.line);
    const url=new URL(location.href);url.searchParams.set('company',office.companyId);url.searchParams.set('line',office.line);history.replaceState(null,'',url.pathname+url.search);
  }
  async function start() {
    context = await api("/me");
    if(params.has('line')&&!context.actor.lines.includes(params.get('line')))throw Object.assign(Error('This office link belongs to a different office line. Sign in with the invited account or open your own office link.'),{status:403});
    if(params.has('company')&&!context.companies.some(c=>c.company_id===params.get('company')))throw Object.assign(Error('This company link is outside your account assignment. Sign in with the invited company account.'),{status:403});
    $("auth").hidden = true;
    $("logout").hidden = context.actor.central;
    $("workspace").hidden = false;
    $("identity").textContent =
      context.actor.name +
      " · " +
      (context.actor.founder
        ? "Founder oversight"
        : context.actor.central
          ? "Central office"
          : "Company staff");
    $("trustReturn").href = context.actor.founder
      ? "founder.html"
      : "admin.html";
    $("trustReturn").textContent = context.actor.founder
      ? "Founder platform"
      : "Trust Admin";
    $("trustReturn").hidden = !context.actor.central;
    options(
      $("companySelect"),
      context.companies,
      (c) => c.company_id,
      (c) => c.name,
    );
    if (context.companies.some((c) => c.company_id === params.get("company")))
      $("companySelect").value = params.get("company");
    options(
      $("lineSelect"),
      context.actor.lines,
      (l) => l,
      (l) => context.lines[l].title,
    );
    if (context.actor.lines.includes(params.get("line")))
      $("lineSelect").value = params.get("line");
    describeOffice(line());
    $('officeTitle').textContent=context.actor.founder?'Founder company-office oversight':context.lines[line()].title;
    $("cataloguePanel").hidden = !(
      context.actor.central && context.actor.lines.includes("MANAGEMENT")
    );
    if (!$("cataloguePanel").hidden) {
      const v = await api("/catalogue");
      options(
        $("catalogueSelect"),
        v.companies.filter(
          (c) => !context.companies.some((x) => x.public_id === c.id),
        ),
        (c) => c.id,
        (c) => c.name,
      );
      options(
        $("linkCompany"),
        [
          {
            company_id: "",
            name: "Create a company record (no existing match)",
          },
          ...context.companies.filter((c) => !c.public_id),
        ],
        (c) => c.company_id,
        (c) => c.name,
      );
    }
    if (context.companies.length) await load();
    else
      message(
        "Connect the official catalogue below to create the three company offices.",
      );
  }
  $("contributionRateForm").onsubmit = (e) => {
    e.preventDefault();
    action(async () => {
      await api(
        path() + "/contribution-settings",
        Object.fromEntries(new FormData(e.target)),
      );
      e.target.reset();
      await load();
    });
  };
  $("profileForm").onsubmit = (e) => {
    e.preventDefault();
    action(async () => {
      await api(
        path() + "/profile",
        Object.fromEntries(new FormData(e.target)),
      );
      message("Company public profile saved.");
    });
  };
  $("recordKind").onchange = () =>
    ($("journalField").hidden = $("recordKind").value !== "JOURNAL");
  $("companySelect").onchange = () => action(load);
  $("lineSelect").onchange = () => action(load);
  $("refresh").onclick = () => action(load);
  $("inviteForm").onsubmit = (e) => {
    e.preventDefault();
    const submit=e.target.querySelector('button');
    if(submit.disabled)return;
    submit.disabled=true;
    action(async () => {
      try {
        const f = Object.fromEntries(new FormData(e.target));
        invitationLink(await api(path() + "/invites", { ...f, line: line() }));
        e.target.reset();
        await load();
      } finally {submit.disabled=false;}
    });
  };
  $('taskForm').onsubmit = (e) => {
    e.preventDefault();
    const submit=e.target.querySelector('button');if(submit.disabled)return;submit.disabled=true;
    action(async () => {
      try {
      await api(path() + "/tasks", {
        ...Object.fromEntries(new FormData(e.target)),
        line: line(),
      });
      e.target.reset();
      await load();
      } finally {submit.disabled=false;}
    });
  };
  $("catalogueForm").onsubmit = (e) => {
    e.preventDefault();
    action(async () => {
      const f = Object.fromEntries(new FormData(e.target));
      if (!f.companyId) delete f.companyId;
      await api("/catalogue", f);
      await start();
    });
  };
  $("recordForm").onsubmit = (e) => {
    e.preventDefault();
    action(async () => {
      const button = e.target.querySelector("button");
      button.disabled = true;
      try {
        if (!pendingRecord) {
          const f = Object.fromEntries(new FormData(e.target));
          const details = {
            date: f.date,
            reference: f.reference,
            evidence: f.evidence,
            notes: f.notes,
          };
          for (const k of ["counterparty", "relatedRecordId"])
            if (f[k]) details[k] = f[k];
          if (f.kind === "JOURNAL") {
            details.lines = f.journalLines
              .trim()
              .split("\n")
              .map((row) => {
                const [account, debit, credit] = row
                  .split(",")
                  .map((v) => v.trim());
                return { account, debit, credit };
              });
          }
          pendingRecord = {
            line: line(),
            requestId: requestId || crypto.randomUUID(),
            kind: f.kind,
            title: f.title,
            details,
          };
          if (f.currency) pendingRecord.currency = f.currency;
          if (f.amount) pendingRecord.amount = f.amount;
          pendingRecord.companyId = cid();
        }
        if (pendingRecord.companyId !== cid() || pendingRecord.line !== line())
          throw Error(
            "Return to the original company and office to retry the pending submission.",
          );
        const { companyId, ...body } = pendingRecord;
        await api(path() + "/records", body);
        pendingRecord = null;
        requestId = null;
        e.target.reset();
        await load();
        message("Record submitted for review.");
      } catch (error) {
        if ([400, 401, 403, 409, 415].includes(error.status)) {
          pendingRecord = null;
          requestId = null;
        } else if (pendingRecord) requestId = pendingRecord.requestId;
        throw error;
      } finally {
        button.disabled = false;
      }
    });
  };
  $("loginForm").onsubmit = (e) => {
    e.preventDefault();const submit=e.target.querySelector('button');if(submit.disabled)return;submit.disabled=true;
    action(async () => {
      try{
        const result=await api("/login", Object.fromEntries(new FormData(e.target)));
        e.target.reset();selectVerifiedOffice(result.office);
        await start();
      }finally{submit.disabled=false;}
    });
  };
  $("acceptForm").onsubmit = (e) => {
    e.preventDefault();const submit=e.target.querySelector('button');if(submit.disabled)return;submit.disabled=true;
    action(async () => {
      try{
        const result=await api("/accept", {token:invitation,password:new FormData(e.target).get("password")});
        e.target.reset();selectVerifiedOffice(result.office);
        $("accept").hidden = true;
        message("Invitation accepted. Sign in to your assigned company office.");
      }finally{submit.disabled=false;}
    });
  };
  $("logout").onclick = () =>
    action(async () => {
      await api("/logout", {});
      location.replace("company-office.html");
    });
  $("exportRecords").onclick = () => {
    const cell = (v) =>
      '"' +
      String(v ?? "")
        .replace(/^[=+@\-]/, "'$&")
        .replaceAll('"', '""') +
      '"';
    const rows = [
      [
        "Record ID",
        "Kind",
        "Title",
        "Date",
        "Currency",
        "Amount",
        "Status",
        "Source",
      ],
      ...workspace.records.map((r) => [
        r.id,
        r.kind,
        r.title,
        r.details.date,
        r.currency,
        r.amount,
        r.status,
        r.details.evidence,
      ]),
    ];
    const url = URL.createObjectURL(
      new Blob([rows.map((row) => row.map(cell).join(",")).join("\r\n")], {
        type: "text/csv;charset=utf-8",
      }),
    );
    const a = node("a");
    a.href = url;
    a.download = "company-office-records.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  action(async () => {
    const v = await api("/directory");
    options(
      $("loginCompany"),
      v.companies,
      (c) => c.company_id,
      (c) => c.name,
    );
    if (params.get("company")) $("loginCompany").value = params.get("company");
    if (params.get("line")) $("loginLine").value = params.get("line");
    if (invitation) {
      $("accept").hidden = false;
      $("auth").hidden = false;
      return;
    }
    try {
      await start();
    } catch (e) {
      if (e.status === 401) {
        $("auth").hidden = false;
        message(
          "Sign in to your company office, or use Trust Admin for a central office.",
        );
      } else if(e.status===403){
        $('logout').hidden=true;
        $('officeTitle').textContent='Office access requires your deployed authority';
        $('officePurpose').textContent='Return to Trust Admin to view your office’s responsibilities and invitation links. If this is your assigned office, ask Founder to review its deployed management permission in Admin Control Centre.';
        message(e.message,true);
      } else throw e;
    }
  });
  window.addEventListener("pagehide", () => {
    for (const id of [
      "staffList",
      "taskList",
      "recordList",
      "auditList",
      "walletList",
      "ledgerList",
      "inviteResult",
      "companyContributionContent",
    ])
      $(id).replaceChildren();
    document.querySelectorAll("form").forEach((f) => f.reset());
    pendingRecord = null;
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) location.reload();
  });
  // The contribution panel is loaded after the office page has established its DOM.
  const script = document.createElement("script");
  script.src = "company-contribution-panel.js";
  document.body.append(script);
})();
