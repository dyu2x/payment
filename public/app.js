const $ = (selector) => document.querySelector(selector);
let me = null;

async function api(url, opts = {}) {
  const response = await fetch(`/api${url}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers || {})
    }
  });

  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function showError(message, target = '#loginError') {
  const element = $(target);
  if (element) element.textContent = message || 'An unexpected error occurred.';
}
function clearError(target = '#loginError') {
  const element = $(target);
  if (element) element.textContent = '';
}

function showView(id) {
  document.querySelectorAll('.view').forEach((element) => element.classList.add('hidden'));
  $(`#${id}`)?.classList.remove('hidden');
  document.querySelectorAll('nav a').forEach((anchor) =>
    anchor.classList.toggle('active', anchor.hash === `#${id}`)
  );
}

document.querySelectorAll('nav a').forEach((anchor) => {
  anchor.addEventListener('click', (event) => {
    event.preventDefault();
    showView(anchor.hash.slice(1));
    location.hash = anchor.hash;
  });
});

function pht(value) {
  return value
    ? new Intl.DateTimeFormat('en-PH', {
        dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Manila'
      }).format(new Date(value))
    : '—';
}
setInterval(() => {
  const clock = $('#clock');
  if (clock) clock.textContent = new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'full', timeStyle: 'medium', timeZone: 'Asia/Manila'
  }).format(new Date());
}, 1000);

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}

async function refresh() {
  const dashboard = await api('/dashboard');
  $('#total').textContent = dashboard.stats.total;
  $('#verified').textContent = dashboard.stats.verified;
  $('#pending').textContent = dashboard.stats.pending;
  $('#review').textContent = dashboard.stats.review;

  const transactions = await api('/transactions');
  $('#txRows').innerHTML = transactions.map((transaction) => `
    <tr>
      <td>${esc(transaction.mesina_reference)}</td>
      <td>${esc(transaction.provider)}</td>
      <td>${esc(transaction.provider_reference || '—')}</td>
      <td>₱${Number(transaction.amount).toFixed(2)}</td>
      <td>${esc(transaction.sender_phone || 'Not supplied')}</td>
      <td>${pht(transaction.first_observed_at)}</td>
      <td>${esc(transaction.verification_status)}</td>
    </tr>`).join('') || '<tr><td colspan="7">No transactions recorded.</td></tr>';

  const notifications = await api('/notifications');
  $('#notificationRows').innerHTML = notifications.map((notification) => `
    <div class="notice-item">
      <b>${esc(notification.title)}</b>
      <p>${esc(notification.body)}</p>
      <small>${pht(notification.created_at)}</small>
    </div>`).join('') || 'No notifications.';

  if (me.permissions.includes('*') || me.permissions.includes('roles.manage')) await loadRoles();
  if (me.permissions.includes('*') || me.permissions.includes('accounts.manage')) await loadAccounts();
  if (me.permissions.includes('*') || me.permissions.includes('branding.manage')) await loadBranding();
}

async function start({ afterLogin = false } = {}) {
  try {
    me = await api('/auth/me');
  } catch (error) {
    if (error.status === 401 && !afterLogin) {
      $('#login').classList.remove('hidden');
      $('#app').classList.add('hidden');
      $('#logout').classList.add('hidden');
      return false;
    }
    throw error;
  }

  // Reveal the authenticated workspace before loading its panels. A panel/API
  // failure must not silently send a successfully authenticated user back to login.
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  $('#logout').classList.remove('hidden');
  clearError('#appError');

  if (location.hash) showView(location.hash.slice(1));
  try {
    await refresh();
  } catch (error) {
    console.error('Dashboard initialization failed:', error);
    showError(`You are signed in, but the dashboard could not finish loading: ${error.message}`, '#appError');
  }
  return true;
}

$('#loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"], button:not([type])');
  const originalText = button?.textContent || 'Sign in';
  const values = new FormData(form);
  const email = String(values.get('email') || '').trim();
  const password = String(values.get('password') || '');

  clearError();
  if (button) { button.disabled = true; button.textContent = 'Signing in…'; }

  try {
    await api('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    await start({ afterLogin: true });
    if (!me) throw new Error('Login succeeded but the user session could not be loaded.');
  } catch (error) {
    console.error('Sign-in failed:', error);
    showError(error.message || 'Sign-in failed. Check the server logs.');
  } finally {
    if (button) { button.disabled = false; button.textContent = originalText; }
  }
});

$('#logout').addEventListener('click', async () => {
  try {
    await api('/auth/logout', { method: 'POST' });
  } finally {
    location.reload();
  }
});

async function loadRoles() {
  try {
    const data = await api('/admin/roles');
    $('#roleEditor').innerHTML = data.roles
      .filter((role) => role.name !== 'Super Admin')
      .map((role) => `
        <div class="role-row">
          <h3>${esc(role.name)}</h3>
          <div>${data.permissions.map((permission) => `
            <label class="perm">
              <input type="checkbox" data-role="${role.id}" value="${esc(permission.key)}"
                ${role.permissions.includes(permission.key) ? 'checked' : ''}>
              ${esc(permission.description)}
            </label>`).join('')}</div>
          <button data-save-role="${role.id}">Save ${esc(role.name)} permissions</button>
        </div>`).join('');

    document.querySelectorAll('[data-save-role]').forEach((button) => {
      button.addEventListener('click', async () => {
        const id = button.dataset.saveRole;
        const permissions = [...document.querySelectorAll(`[data-role="${id}"]:checked`)]
          .map((input) => input.value);
        try {
          await api(`/admin/roles/${id}/permissions`, {
            method: 'PUT', body: JSON.stringify({ permissions })
          });
          button.textContent = 'Saved';
        } catch (error) {
          button.textContent = error.message;
        }
      });
    });
  } catch (error) {
    $('#roleEditor').textContent = error.message;
  }
}


async function loadAccounts() {
  try {
    const rows = await api('/admin/payment-accounts');
    $('#accountRows').innerHTML = rows.map((a) => `<tr><td>${esc(a.provider)}${a.institution_name ? ' · '+esc(a.institution_name) : ''}</td><td>${esc(a.account_label)}</td><td>${esc(a.account_holder || '—')}</td><td>${esc(a.account_identifier)}</td><td>${esc(a.integration_status)}${a.is_active ? '' : ' · Inactive'}</td><td><button type="button" data-edit-account="${a.id}">Edit</button> <button type="button" class="secondary" data-disable-account="${a.id}">Deactivate</button></td></tr>`).join('') || '<tr><td colspan="6">No personal accounts saved.</td></tr>';
    rows.forEach((a) => {
      const edit = document.querySelector(`[data-edit-account="${a.id}"]`);
      edit?.addEventListener('click', () => { const form=$('#accountForm'); for (const k of ['id','provider','institution_name','account_label','account_holder','account_identifier','account_type','notes']) form.elements[k].value = k==='id'?a.id:(a[k]||''); form.scrollIntoView({behavior:'smooth'}); });
      document.querySelector(`[data-disable-account="${a.id}"]`)?.addEventListener('click', async () => { if(!confirm('Deactivate this account record?'))return; try { await api(`/admin/payment-accounts/${a.id}`,{method:'DELETE'}); await loadAccounts(); } catch(e) { $('#accountMsg').textContent=e.message; } });
    });
  } catch (e) { $('#accountRows').innerHTML=`<tr><td colspan="6">${esc(e.message)}</td></tr>`; }
}
$('#accountForm').addEventListener('submit', async (event) => {
  event.preventDefault(); const form=event.currentTarget; const data=Object.fromEntries(new FormData(form)); const id=data.id; delete data.id;
  try { if(id) await api(`/admin/payment-accounts/${id}`,{method:'PUT',body:JSON.stringify(data)}); else await api('/admin/payment-accounts',{method:'POST',body:JSON.stringify(data)}); form.reset(); form.elements.id.value=''; $('#accountMsg').textContent='Account record saved. No provider connection or payment verification was performed.'; await loadAccounts(); }
  catch(e) { $('#accountMsg').textContent=e.message; }
});
$('#accountCancel').addEventListener('click',()=>{$('#accountForm').reset();$('#accountForm').elements.id.value='';$('#accountMsg').textContent='';});

async function loadBranding() {
  try {
    const branding = await api('/admin/branding');
    for (const [key, value] of Object.entries(branding)) {
      const element = $(`[name="${key}"]`);
      if (element && typeof value === 'string') element.value = value;
    }
  } catch (error) {
    $('#brandingMsg').textContent = error.message;
  }
}

$('#brandingForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget));
  try {
    await api('/admin/branding', { method: 'PUT', body: JSON.stringify(data) });
    $('#brandingMsg').textContent = 'Branding saved.';
    $('#appName').textContent = data.appName;
    $('#heading').textContent = data.appName;
  } catch (error) {
    $('#brandingMsg').textContent = error.message;
  }
});

(async () => {
  try {
    const branding = await api('/public-config');
    if (branding.appName) {
      $('#appName').textContent = branding.appName;
      $('#heading').textContent = branding.appName;
      $('#subtitle').textContent = branding.subtitle || '';
    }
  } catch (error) {
    console.warn('Unable to load public branding:', error);
  }

  try {
    await start();
  } catch (error) {
    console.error('Application initialization failed:', error);
    $('#login').classList.remove('hidden');
    showError(`Application initialization failed: ${error.message}`);
  }
})();
