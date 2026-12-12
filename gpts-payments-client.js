(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const founder = document.body.dataset.paymentsRole === 'founder';
  const customer = document.body.dataset.paymentsRole === 'customer';
  const base = founder ? '/api/founder/gpts-payments' : customer ? '/api/gpts-payments/customer' : '/api/beneficiary/gpts-payments';
  let next = null, loading = false, overview, requestId = crypto.randomUUID(), saved = false, submission = null;
  const text = (tag, value, className) => { const el = document.createElement(tag); el.textContent = value; if (className) el.className = className; return el; };
  function status(value) { $('pageStatus').textContent = value; }
  async function api(path, options = {}) {
    const response = await fetch(base + path, { credentials: 'same-origin', cache: 'no-store', ...options });
    if (!customer && response.status === 401) throw Error('Please sign in again to continue.');
    if (customer && response.status === 401) { location.replace('gpts-customer-access.html'); throw Error('Please sign in.'); }
    if (response.status === 423) { location.replace('beneficiary-wallet-login.html'); throw Error('Unlock your wallet to continue.'); }
    const data = await response.json();
    if (!response.ok || !data.ok) throw Object.assign(Error(data.error || 'Unable to load payment records.'), { status: response.status });
    return data;
  }
  const post = (path, body) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  function render(item) {
    const card = text('article', '', 'instruction');
    card.append(text('h3', item.recipient_name), text('span', item.status === 'CANCELLED' ? 'Cancelled' : 'Awaiting channel', 'badge'));
    card.append(text('p', `${item.currency.trim()} ${item.amount} · ${item.corridor_id.replace('-', ' → ')}`));
    card.append(text('p', item.payout_method === 'BANK' ? 'Bank account' : 'Mobile wallet'));
    if (item.purpose) card.append(text('p', item.purpose));
    card.append(text('p', 'Reference: ' + item.instruction_id, 'caption'), text('p', new Date(item.created_at).toLocaleString(), 'caption'));
    if (founder) {
      card.append(text('p', (item.customer_id?'GPTS customer: ':'Beneficiary record: ') + (item.customer_id||item.beneficiary_id), 'caption'));
      const button = text('button', 'View audit history'); button.type = 'button'; button.className = 'secondary';
      const history = text('div', '');
      button.onclick = async () => { button.disabled = true; try { const data = await api('/instructions/' + item.instruction_id + '/events'); history.replaceChildren(...data.events.map(event => text('p', `${new Date(event.created_at).toLocaleString()} · ${event.action} · ${event.actor_role} ${event.actor_id}`, 'caption'))); if (!data.events.length) history.textContent = 'No events recorded.'; } catch (error) { status(error.message); } finally { button.disabled = false; } };
      card.append(button, history);
    } else if (item.status === 'AWAITING_CHANNEL') {
      const button = text('button', 'Cancel instruction'); button.type = 'button'; button.className = 'secondary';
      button.onclick = async () => { button.disabled = true; try { await post('/instructions/' + item.instruction_id + '/cancel', {}); status('Instruction cancelled. No funds were moved.'); await load(); } catch (error) { status(error.message); } finally { button.disabled = false; } };
      card.append(button);
    }
    return card;
  }
  async function load(append = false) {
    if (loading) return; loading = true; $('refreshInstructions').disabled = $('moreInstructions').disabled = true;
    try {
      const data = await api('/instructions' + (append && next ? '?before=' + encodeURIComponent(next) : ''));
      if (!append) $('instructionList').replaceChildren();
      if (!append && !data.instructions.length) $('instructionList').append(text('p', 'No transfer instructions have been recorded.'));
      for (const item of data.instructions) $('instructionList').append(render(item));
      next = data.next; $('moreInstructions').hidden = !next;
    } catch (error) { status(error.message); } finally { loading = false; $('refreshInstructions').disabled = $('moreInstructions').disabled = false; }
  }
  async function loadGptsUpdates() {
    const target=$('gptsUpdatesList');
    if(!target)return;
    target.replaceChildren(text('p','Loading GPTS Updates…'));
    try{
      const data=await api('/updates');target.replaceChildren();
      if(!data.updates.length){target.append(text('p','No GPTS Updates have been published yet.'));return;}
      for(const update of data.updates){const card=text('article','');card.className='instruction';card.append(text('h3',update.title),text('p',update.body),text('small',new Date(update.created_at).toLocaleString(),'caption'));target.append(card);}
    }catch(error){target.replaceChildren(text('p',error.message));}
  }
  const refreshGptsUpdates=$('refreshGptsUpdates');if(refreshGptsUpdates)refreshGptsUpdates.onclick=loadGptsUpdates;
  const updatesForm=$('gptsUpdateForm');if(updatesForm)updatesForm.onsubmit=async event=>{event.preventDefault();const button=updatesForm.querySelector('button[type=submit]');button.disabled=true;try{const savedUpdate=await post('/updates',Object.fromEntries(new FormData(updatesForm)));updatesForm.reset();status('Update published to GPTS customers and beneficiaries.');await loadGptsUpdates();}catch(error){status(error.message);}finally{button.disabled=false;}};
  if($('gptsUpdatesList'))loadGptsUpdates();
  $('refreshInstructions').onclick = () => load(); $('moreInstructions').onclick = () => load(true);
  async function loadBeneficiaryServices() {
    const form=$('gptsBeneficiaryRecipientForm');
    if(!form)return;
    const button=$('gptsCardApplicationButton');
    try{
      const result=await api('/recipients'),list=$('gptsBeneficiaryRecipients'),select=$('savedRecipientSelect');
      list.replaceChildren();select.replaceChildren(new Option('Enter a new recipient below',''));
      if(!result.recipients.length)list.append(text('p','No saved GPTS recipients yet.'));
      for(const recipient of result.recipients){
        const row=text('article','');row.className='gpts-beneficiary-recipient';
        const details=text('div','');details.append(text('strong',recipient.name),text('p',recipient.label+' · '+recipient.country+' · '+recipient.method.replace('_',' ')),text('small',recipient.network+' · ending '+recipient.lastFour));
        const remove=text('button','Remove');remove.type='button';remove.className='secondary';remove.onclick=async()=>{remove.disabled=true;try{await post('/recipients/'+encodeURIComponent(recipient.recipientId)+'/archive',{});$('gptsRecipientStatus').textContent='Recipient removed from your active list.';await loadBeneficiaryServices();}catch(error){$('gptsRecipientStatus').textContent=error.message;}finally{remove.disabled=false;}};
        row.append(details,remove);list.append(row);select.add(new Option(recipient.name+' · '+recipient.label+' · '+recipient.country+' · ••••'+recipient.lastFour,recipient.recipientId));
      }
      select.onchange=()=>{const recipient=result.recipients.find(item=>item.recipientId===select.value);if(!recipient)return;$('instructionForm').elements.recipientName.value=recipient.name;$('instructionForm').elements.payoutMethod.value=recipient.method;const origin=$('paymentOrigin').value;if(recipient.country!==origin&&overview.corridors.some(route=>route.origin_country.trim()===origin&&route.destination_country.trim()===recipient.country)){$('paymentDestination').value=recipient.country;$('paymentDestination').dispatchEvent(new Event('change'));$('gptsRecipientStatus').textContent='Saved recipient selected and receiving country matched. Transfer channels are not connected; no money moves.';}else $('gptsRecipientStatus').textContent='Recipient selected. Check the sending and receiving countries before saving; transfer channels are not connected.';};
    }catch(error){$('gptsRecipientStatus').textContent=error.message;}
    try{
      const data=await api('/card-application'),application=data.application;
      if(application){$('gptsCardApplicationStatus').textContent='Your request is recorded and waiting for an authorised card issuer. No card number or CVV exists yet.';button.textContent='Interest recorded';button.disabled=true;}
      else {$('gptsCardApplicationStatus').textContent='No card request recorded. GPTS is awaiting an authorised issuer before it can issue cards.';button.onclick=async()=>{button.disabled=true;try{const saved=await post('/card-application',{});$('gptsCardApplicationStatus').textContent=saved.message;button.textContent='Interest recorded';}catch(error){$('gptsCardApplicationStatus').textContent=error.message;button.disabled=false;}};}
    }catch(error){$('gptsCardApplicationStatus').textContent=error.message;}
    const relationship=$('beneficiaryRecipientRelationship'),customWrap=$('beneficiaryCustomLabelWrap');
    if(relationship)relationship.onchange=()=>{customWrap.hidden=relationship.value!=='OTHER';form.elements.customLabel.required=relationship.value==='OTHER';};
    form.onsubmit=async event=>{event.preventDefault();const save=form.querySelector('button[type=submit]');save.disabled=true;try{const data=Object.fromEntries(new FormData(form));if(data.label==='OTHER')data.label=String(data.customLabel||'').trim();delete data.customLabel;const result=await post('/recipients',data);form.reset();relationship?.onchange?.();$('gptsRecipientStatus').textContent=result.message;await loadBeneficiaryServices();}catch(error){$('gptsRecipientStatus').textContent=error.message;}finally{save.disabled=false;}};
  }
  if (!founder) {
    function currencies() {
      const origin = $('paymentCorridor').value.split('-')[0];
      $('paymentCurrency').replaceChildren(...overview.countries[origin].currencies.map(code => new Option(code, code)));
    }
    const sending=$('paymentOrigin'),receiving=$('paymentDestination');
    function updateCountries(preserve=false){
      if(!sending||!receiving)return;
      const destination=preserve?receiving.value:'';
      const routes=overview.corridors.filter(route=>route.origin_country.trim()===sending.value);
      receiving.replaceChildren(...routes.map(route=>new Option(overview.countries[route.destination_country.trim()].name,route.destination_country.trim())));
      if(destination&&routes.some(route=>route.destination_country.trim()===destination))receiving.value=destination;
      updateCorridor();
    }
    function updateCorridor(){
      if(!sending||!receiving)return;
      $('paymentCorridor').value=sending.value+'-'+receiving.value;
      currencies();
      for(const card of $('paymentRoutes').children)card.hidden=card.dataset.origin!==sending.value;
    }
    $('paymentCorridor').onchange = currencies;
    if(sending&&receiving){sending.onchange=()=>updateCountries(true);receiving.onchange=updateCorridor;}

    $('newInstruction').onclick = () => { $('instructionForm').reset(); if(sending&&receiving)updateCountries();else currencies(); requestId = crypto.randomUUID(); saved = false; submission = null; status('Ready for a new instruction.'); };
    $('instructionForm').onsubmit = async event => {
      event.preventDefault(); if (saved) { status('This instruction is already saved. Choose Start another for a new instruction.'); return; }
      const current = { ...Object.fromEntries(new FormData($('instructionForm'))), requestId };
      if (submission && JSON.stringify(submission) !== JSON.stringify(current)) { status('The previous instruction may already be saved. Refresh your instructions to check, or retry its original details. Choose Start another to enter different details.'); return; }
      submission ??= current;
      const fields = $('instructionFields'); fields.disabled = true;
      try {
        // Keep the exact payload and id after a lost response so retry cannot duplicate it.
        const result = await post('/instructions', submission); saved = true;
        status('Instruction saved: ' + result.instruction.instruction_id + '. Awaiting channel; no funds moved.'); await load();
      } catch (error) { if (error.status === 400 || error.status === 415) submission = null; status(error.message); } finally { fields.disabled = false; }
    };
    (async () => { try {
      overview = await api('/overview');
      for (const route of overview.corridors) {
        const label = `${overview.countries[route.origin_country.trim()].name} → ${overview.countries[route.destination_country.trim()].name}`;
        const card = text('div', '', 'route'); if(sending&&receiving)card.dataset.origin=route.origin_country.trim(); card.append(text('strong', label), text('div', 'Awaiting provider connection', 'caption')); $('paymentRoutes').append(card);
        $('paymentCorridor').append(new Option(label, route.corridor_id));
      }
      if(sending&&receiving){
        sending.replaceChildren(...Object.entries(overview.countries).map(([code,value])=>new Option(value.name,code)));
        const legacy=$('legacyPaymentRoute');if(legacy)legacy.hidden=true;
        updateCountries();
      }else currencies();
      $('instructionFields').disabled = false; await load(); if(!customer) await loadBeneficiaryServices();
    } catch (error) { status(error.message); } })();
  } else load();
})();
