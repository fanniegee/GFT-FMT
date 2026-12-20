(() => {
  const names = new Map([['tv', 'GFT-TV'], ['spotlight', 'Spotlight Studio'], ['library', 'GFT-Library']]);
  const department = new URLSearchParams(location.search).get('department') || 'tv';
  const accessView = new URLSearchParams(location.search).get('access') === '1';
  const returnTarget = (() => {
    const raw = new URLSearchParams(location.search).get('returnTo') || '';
    try {
      const target = new URL(raw, location.origin);
      return target.origin === location.origin && ['/spotlight-publishing-review.html','/spotlight-marketing-review.html'].includes(target.pathname)
        ? target.pathname + target.hash
        : '';
    } catch { return ''; }
  })();
  const get = id => document.getElementById(id);
  if (!names.has(department)) {
    get('status').textContent = 'Choose a department.';
    return;
  }

  const themes = {
    tv: { name: 'GFT.TV', mark: 'TV', tagline: 'Four Worlds. One Destination.', home: 'https://gft-tv.onrender.com', description: 'Welcome to GFT.TV administration. Sign in or accept your invitation to join the television team.' },
    library: { name: 'Guvaza Library', mark: '▤', tagline: 'Knowledge • Heritage • Imagination', home: 'library.html', description: 'A home for knowledge, heritage and imagination. Sign in or accept your invitation to join the Library team.' },
    spotlight: { name: 'Spotlight Studio', mark: '✦', tagline: 'Create • Collaborate • Inspire', home: 'https://gft-spotlight-studio.onrender.com/', description: 'Support our creative community. Sign in or accept your invitation to join the Spotlight Studio team.' }
  };
  const theme = themes[department];
  document.body.dataset.department = department;
  document.title = theme.name + (department === 'spotlight' ? ' Admin' : ' Admin | Guvaza Family Trust');
  get('departmentBrand').textContent = theme.name;
  get('departmentMark').innerHTML = department === 'spotlight' ? '<img src="/assets/spotlight-icon.svg?v=20261214-1" alt="Spotlight Studio emblem">' : theme.mark;
  if (department === 'spotlight') {
    const icon = document.querySelector('link[rel="icon"]');
    if (icon) icon.href = '/assets/spotlight-icon.svg?v=20261214-1';
    const departmentLinks = document.querySelectorAll('nav a');
    departmentLinks.forEach(link => {
      const target = new URL(link.href).searchParams.get('department');
      if (target === 'tv') link.textContent = 'Television';
      if (target === 'library') link.textContent = 'Library';
    });
  }
  get('departmentTagline').textContent = theme.tagline;
  get('departmentDescription').textContent = theme.description;
  get('departmentHome').href = theme.home;
  get('departmentBack').href = theme.home;
  document.querySelectorAll('nav a').forEach(link => {
    if (new URL(link.href).searchParams.get('department') === department) link.setAttribute('aria-current', 'page');
  });

  const base = '/api/staff-admin/' + department;
  let invitation = new URLSearchParams(location.hash.slice(1)).get('invite');
  let officeInvitation = new URLSearchParams(location.hash.slice(1)).get('office-invite');
  let officeAccepted = null;
  if (invitation || officeInvitation) history.replaceState(null, '', location.pathname + location.search);
  get('heading').textContent = names.get(department) + ' Admin';

  async function request(path, body) {
    const response = await fetch(base + path, body === undefined ? {} : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Request failed (' + response.status + ').');
    return result;
  }

  async function refresh() {
    const { staff, canInviteSuperAdmin, canInviteAdmin, canReviewPublishing, founder } = await request('/me');
    if (staff?.role === 'SUPER_ADMIN' && !invitation && !officeInvitation && !accessView) {
      const dashboards = { spotlight: '/spotlight-super-admin.html', library: '/library-super-admin.html', tv: '/tv-super-admin.html' };
      if (returnTarget || dashboards[department]) { location.replace(returnTarget || dashboards[department]); return; }
    }
    get('account').hidden = (!staff && !officeAccepted) || Boolean(invitation) || Boolean(officeInvitation);
    get('login').hidden = Boolean(staff || invitation || officeInvitation || officeAccepted);
    get('accept').hidden = !invitation && !officeInvitation;
    get('invite').hidden = Boolean(invitation || officeInvitation || officeAccepted) || !(canInviteSuperAdmin || canInviteAdmin);
    get('delegation').hidden = !founder || Boolean(invitation || officeInvitation || officeAccepted);
    get('identity').textContent = officeAccepted ? officeAccepted.office + ' · ' + officeAccepted.roleTitle + ' · WORKROOM 01 appointment accepted. Your dedicated office workspace will be made available when its workbench is connected.' : (staff ? staff.name + ' · ' + (staff.role === 'SUPER_ADMIN' ? 'Super Admin' : 'Admin') : '');
    get('logout').hidden = Boolean(officeAccepted);
    if (officeInvitation) get('accept').querySelector('h2').textContent = 'Accept Author Workroom office appointment';
    get('spotlightReview').hidden = department !== 'spotlight' || !staff || !canReviewPublishing;
    const roles = get('invite').elements.role;
    roles.replaceChildren();
    if (canInviteSuperAdmin) roles.add(new Option('Super Admin', 'SUPER_ADMIN'));
    if (canInviteAdmin) roles.add(new Option('Admin', 'ADMIN'));
  }

  async function perform(action) {
    try { get('status').textContent = ''; await action(); }
    catch (error) { get('status').textContent = error.message; }
  }

  function onSubmit(id, action) {
    const form = get(id);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(form));
      perform(async () => {
        const button = form.querySelector('button');
        button.disabled = true;
        try { await action(values, form); }
        finally { button.disabled = false; }
      });
    });
  }

  onSubmit('login', async (values, form) => {
    await request('/login', values);
    form.reset();
    await refresh();
  });
  onSubmit('accept', async (values, form) => {
    if (officeInvitation) {
      const accepted = await request('/office-accept', { ...values, token: officeInvitation });
      officeInvitation = null;
      form.reset();
      if (!accepted.path) throw new Error('Appointment accepted, but its office workspace could not be located. Contact Spotlight administration.');
      get('status').textContent = 'Appointment accepted. Opening your dedicated WORKROOM 01 office workspace…';
      location.replace(accepted.path);
      return;
    }
    await request('/accept', { ...values, token: invitation });
    invitation = null;
    form.reset();
    await refresh();
    get('status').textContent = 'Account activated. You can now sign in.';
  });
  onSubmit('invite', async values => {
    get('linkLabel').hidden = true;
    get('inviteLink').value = '';
    const result = await request('/invitations', values);
    get('inviteLink').value = new URL(result.path, location.origin).href;
    get('linkLabel').hidden = false;
    get('inviteLink').select();
  });
  onSubmit('delegation', async values => {
    await request('/delegation', { email: values.email, enabled: values.enabled === 'true' });
    get('status').textContent = 'Invitation authority saved.';
  });
  get('logout').addEventListener('click', () => perform(async () => {
    await request('/logout', {});
    get('inviteLink').value = '';
    get('linkLabel').hidden = true;
    await refresh();
  }));
  perform(refresh);
})();

