(() => {
  'use strict';
  const main = document.querySelector('main[data-payments-layout="beneficiary"]') ||
    (document.body.dataset.paymentsRole === 'beneficiary' ? document.querySelector('main') : null);
  if (!main) return;

  const status = main.querySelector('#pageStatus');
  const routePanel = main.querySelector(':scope > section.panel');
  const transferGroup = main.querySelector(':scope > .layout:not(.gpts-beneficiary-services)');
  const serviceGroup = main.querySelector(':scope > .gpts-beneficiary-services');
  const accountPanel = serviceGroup?.querySelector('#gptsCardServiceHeading')?.closest('.panel');
  const recipientPanel = serviceGroup?.querySelector('#gptsSavedRecipientsHeading')?.closest('.panel');
  if (!status || !routePanel || !transferGroup || !accountPanel || !recipientPanel) return;

  const home = document.createElement('section');
  home.className = 'gpts-beneficiary-view';
  home.dataset.gptsBeneficiaryView = 'home';
  home.innerHTML = '<section class="panel"><p class="badge">GPTS · BENEFICIARY SERVICES</p><h1 class="gpts-beneficiary-home-title">Welcome to GPTS Payments</h1><p>Manage your regional transfer instructions, GPTS Visa interest and saved recipients from the buttons below.</p><p class="notice">A saved transfer instruction does not move money. Transfer channels and a card issuer are still awaiting official provider connections.</p><div class="layout"><button type="button" data-gpts-jump="transfers">Start or review a transfer</button><button type="button" class="secondary" data-gpts-jump="accounts">View GPTS Visa service</button></div></section>';

  const transfer = document.createElement('section');
  transfer.className = 'gpts-beneficiary-view';
  transfer.dataset.gptsBeneficiaryView = 'transfers';
  transfer.append(routePanel, transferGroup);

  const accounts = document.createElement('section');
  accounts.className = 'gpts-beneficiary-view';
  accounts.dataset.gptsBeneficiaryView = 'accounts';
  const accountActivity = document.createElement('section');
  accountActivity.className = 'panel';
  accountActivity.innerHTML = '<h2>Transaction history</h2><p>No confirmed GPTS transactions are recorded for this beneficiary service account. Saved instructions remain under Transfer and are not completed payments.</p><h2>Deposits and cardless withdrawals</h2><p class="notice">Cash-in and cash-out reference codes are unavailable until GPTS connects an authorised deposit and redemption provider. No code or account credit will be created before a provider can confirm the payment or cash redemption.</p>';
  accounts.append(accountPanel, accountActivity);

  const recipients = document.createElement('section');
  recipients.className = 'gpts-beneficiary-view';
  recipients.dataset.gptsBeneficiaryView = 'recipients';
  recipients.append(recipientPanel);

  main.replaceChildren(status, home, transfer, accounts, recipients);

  const icons = {
    home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    transfers: '<path d="M4 7h14m0 0-4-4m4 4-4 4M20 17H6m0 0 4-4m-4 4 4 4"/>',
    accounts: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18m-4 5h2"/>',
    recipients: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6m2-9a3 3 0 1 0 0-6m1 9c2.2.5 3.8 2.5 4 5"/>'
  };
  const labels = { home: 'Home', transfers: 'Transfer', accounts: 'Accounts', recipients: 'Recipients' };
  const nav = document.createElement('nav');
  nav.className = 'gpts-beneficiary-nav';
  nav.setAttribute('aria-label', 'GPTS beneficiary services');

  function show(name, scroll = true) {
    if (!labels[name]) name = 'home';
    for (const view of main.querySelectorAll('[data-gpts-beneficiary-view]')) {
      view.hidden = view.dataset.gptsBeneficiaryView !== name;
    }
    for (const button of nav.querySelectorAll('button')) {
      if (button.dataset.gptsNav === name) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    if (scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
    history.replaceState(null, '', '#' + name);
  }

  for (const name of ['home', 'transfers', 'accounts', 'recipients']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.gptsNav = name;
    button.setAttribute('aria-label', labels[name]);
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + icons[name] + '</svg><span>' + labels[name] + '</span>';
    button.addEventListener('click', () => show(name));
    nav.append(button);
  }
  for (const button of home.querySelectorAll('[data-gpts-jump]')) {
    button.addEventListener('click', () => show(button.dataset.gptsJump));
  }
  document.body.append(nav);
  const cardFront = document.getElementById('gptsBeneficiaryCardFront');
  const cardBack = document.getElementById('gptsBeneficiaryCardBack');
  const cardFlipper = document.getElementById('gptsBeneficiaryCardFlipper');
  if (cardFront && cardBack && cardFlipper) {
    const flip = () => {
      const showBack = cardBack.hidden;
      cardFlipper.classList.toggle('is-flipped', showBack);
      cardFront.hidden = showBack;
      cardBack.hidden = !showBack;
      cardFront.setAttribute('aria-hidden', String(showBack));
      cardBack.setAttribute('aria-hidden', String(!showBack));
    };
    cardBack.hidden = true;
    cardBack.setAttribute('aria-hidden', 'true');
    for (const face of [cardFront, cardBack]) {
      face.setAttribute('role', 'button');
      face.setAttribute('tabindex', '0');
      face.addEventListener('click', flip);
      face.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          flip();
        }
      });
    }
    fetch('/api/beneficiary/me', { credentials: 'same-origin', cache: 'no-store' })
      .then(response => response.ok ? response.json() : null)
      .then(result => {
        const name = result?.beneficiary?.fullName || result?.beneficiary?.name;
        const holder = document.getElementById('gptsBeneficiaryCardHolder');
        if (name && holder) holder.textContent = name;
      }).catch(() => {});
  }

  // This page is the beneficiary GPTS service, so read the authenticated
  // beneficiary wallet balance from the existing server-authoritative endpoint.
  async function loadBeneficiaryGptsBalance() {
    const value = document.getElementById('gptsBeneficiaryBalanceValue');
    const meta = document.getElementById('gptsBeneficiaryBalanceMeta');
    if (!value || !meta) return;
    try {
      const response = await fetch('/api/beneficiary/wallet', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || 'Balance unavailable');
      if (!data.wallet) {
        value.textContent = 'No active wallet';
        meta.textContent = 'A GPTS wallet has not yet been assigned to this beneficiary.';
        return;
      }
      const currency = String(data.wallet.currency || '').trim().toUpperCase();
      const amount = Number(data.wallet.balance);
      if (!currency || !Number.isFinite(amount)) throw new Error('The wallet balance could not be verified.');
      value.textContent = new Intl.NumberFormat(undefined, {
        style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2
      }).format(amount);
      meta.textContent = 'Account ' + String(data.wallet.accountNumber || 'reference unavailable') + ' · Live wallet balance';
    } catch (error) {
      value.textContent = 'Balance unavailable';
      meta.textContent = error.message || 'Unable to load the GPTS account balance.';
    }
  }
  loadBeneficiaryGptsBalance();
  const requested = location.hash.slice(1);
  show(labels[requested] ? requested : 'home', false);
})();
