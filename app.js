(function () {
  var STORAGE_KEY = 'superadmin_api_base';
  var TOKEN_KEY = 'superadmin_auth_token';
  var DEFAULT_GAS_URL =
    'https://script.google.com/macros/s/AKfycbzJCw9wurGbCCfGNAkIXwDoPGTuFBEzHzPwct2_ATOrx7NsCtxusu0xYE13RPwyNofwsA/exec';

  var apiBase = localStorage.getItem(STORAGE_KEY) || DEFAULT_GAS_URL;
  var authToken = sessionStorage.getItem(TOKEN_KEY) || '';
  var csrfToken = '';
  var allCompanies = [];
  var activeUsersList = [];
  var activityLogsList = [];
  var activeStatus = 'all';
  var activeView = 'companies';
  var needsSetupMode = false;
  var autoRefreshTimer = null;

  var loginView = document.getElementById('loginView');
  var consoleView = document.getElementById('consoleView');
  var apiBaseInput = document.getElementById('apiBaseInput');
  var setupFields = document.getElementById('setupFields');
  var fullNameInput = document.getElementById('fullNameInput');
  var phoneInput = document.getElementById('phoneInput');
  var emailInput = document.getElementById('emailInput');
  var passwordInput = document.getElementById('passwordInput');
  var togglePwBtn = document.getElementById('togglePwBtn');
  var loginForm = document.getElementById('loginForm');
  var loginBtn = document.getElementById('loginBtn');
  var loginError = document.getElementById('loginError');
  var adminMeta = document.getElementById('adminMeta');
  var companiesBody = document.getElementById('companiesBody');
  var activeUsersBody = document.getElementById('activeUsersBody');
  var activityBody = document.getElementById('activityBody');
  var searchInput = document.getElementById('searchInput');
  var userSearchInput = document.getElementById('userSearchInput');
  var activitySearchInput = document.getElementById('activitySearchInput');
  var autoRefreshChk = document.getElementById('autoRefreshChk');
  var detailModal = document.getElementById('detailModal');
  var modalTitle = document.getElementById('modalTitle');
  var modalBody = document.getElementById('modalBody');

  if (apiBaseInput) apiBaseInput.value = apiBase;

  if (togglePwBtn && passwordInput) {
    togglePwBtn.addEventListener('click', function () {
      var show = passwordInput.type === 'password';
      passwordInput.type = show ? 'text' : 'password';
      togglePwBtn.textContent = show ? 'Hide' : 'Show';
    });
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtTime(iso) {
    if (!iso) return '-';
    try {
      return new Date(iso).toLocaleString('en-IN');
    } catch (e) {
      return String(iso);
    }
  }

  function toast(msg, isError) {
    var box = document.getElementById('toastBox');
    if (!box) return;
    var el = document.createElement('div');
    el.className = 'toast' + (isError ? ' error' : '');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3500);
  }

  async function api(path, options) {
    options = options || {};
    var method = (options.method || 'GET').toUpperCase();
    var cleanBase = apiBase.replace(/\/+$/, '');
    var isGas = cleanBase.indexOf('script.google.com') !== -1;

    if (isGas) {
      var payload = undefined;
      if (options.body && typeof options.body === 'string') {
        try {
          payload = JSON.parse(options.body);
        } catch (err) {
          payload = options.body;
        }
      }
      var gasRes;
      try {
        gasRes = await fetch(cleanBase, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            route: path,
            method: method,
            authToken: authToken,
            csrfToken: csrfToken,
            payload: payload,
          }),
        });
      } catch (netErr) {
        throw new Error(
          'Cannot reach Apps Script. Ensure Deploy -> Who has access is set to "Anyone".'
        );
      }
      var gasText = await gasRes.text();
      var gasData = {};
      if (gasText) {
        try {
          gasData = JSON.parse(gasText);
        } catch (e) {
          gasData = { error: gasText };
        }
      }
      var logicalStatus =
        typeof gasData.__status === 'number'
          ? gasData.__status
          : gasRes.ok
            ? 200
            : gasRes.status;
      if (logicalStatus >= 400 || !gasRes.ok) {
        throw new Error(gasData.error || 'Request failed (' + logicalStatus + ')');
      }
      return gasData;
    }

    var headers = Object.assign({}, options.headers || {});
    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    if (authToken) {
      headers['Authorization'] = 'Bearer ' + authToken;
    }
    if (method !== 'GET' && method !== 'HEAD' && csrfToken) {
      headers['X-CSRF-Token'] = csrfToken;
    }

    var res = await fetch(cleanBase + path, {
      method: method,
      headers: headers,
      body: options.body,
      credentials: 'include',
    });

    var text = await res.text();
    var data = {};
    if (text) {
      try {
        data = JSON.parse(text);
      } catch (e) {
        data = { error: text };
      }
    }
    if (!res.ok) {
      throw new Error(data.error || 'Request failed (' + res.status + ')');
    }
    return data;
  }

  async function checkSetupStatus() {
    try {
      var st;
      try {
        st = await api('/api/auth/superadmin-setup-status');
      } catch (inner) {
        st = await api('/api/auth/setup-status');
      }
      needsSetupMode = Boolean(st && st.needsSetup);
    } catch (e) {
      needsSetupMode = false;
    }
    if (setupFields) setupFields.classList.toggle('hidden', !needsSetupMode);
    if (loginBtn) {
      loginBtn.textContent = needsSetupMode
        ? 'Create First Super Admin Account'
        : 'Sign In to Super Admin Console';
    }
  }

  function startAutoRefresh() {
    stopAutoRefresh();
    if (autoRefreshChk && autoRefreshChk.checked) {
      autoRefreshTimer = setInterval(function () {
        if (!consoleView.classList.contains('hidden')) {
          loadOverview(true);
        }
      }, 15000);
    }
  }

  function stopAutoRefresh() {
    if (autoRefreshTimer) {
      clearInterval(autoRefreshTimer);
      autoRefreshTimer = null;
    }
  }

  function showLogin(msg) {
    stopAutoRefresh();
    loginView.classList.remove('hidden');
    consoleView.classList.add('hidden');
    if (msg) {
      loginError.textContent = msg;
      loginError.classList.remove('hidden');
    } else {
      loginError.classList.add('hidden');
    }
  }

  function showConsole(user) {
    loginView.classList.add('hidden');
    consoleView.classList.remove('hidden');
    adminMeta.textContent =
      (user.full_name || 'Super Admin') + ' (' + (user.email || '') + ')';
    startAutoRefresh();
  }

  async function loadOverview(silent) {
    if (!silent) {
      companiesBody.innerHTML =
        '<tr><td colspan="6" class="empty-cell">Loading agencies &amp; live activity...</td></tr>';
    }
    try {
      var res = await api('/api/superadmin/overview');
      allCompanies = res.companies || [];
      activeUsersList = res.activeUsers || [];
      activityLogsList = res.activityLogs || [];
      var s = res.summary || {};
      document.getElementById('kpiTotal').textContent = s.totalCompanies ?? allCompanies.length;
      document.getElementById('kpiPending').textContent = s.pendingApprovals ?? 0;
      document.getElementById('kpiApproved').textContent = s.approvedCompanies ?? 0;
      document.getElementById('kpiDrive').textContent = s.driveLinkedCompanies ?? 0;
      document.getElementById('kpiOnline').textContent = s.activeSessionsCount ?? 0;
      renderTable();
      renderActiveUsers();
      renderActivityLogs();
    } catch (err) {
      if (!silent) {
        companiesBody.innerHTML =
          '<tr><td colspan="6" class="empty-cell">' + esc(err.message) + '</td></tr>';
        toast(err.message, true);
      }
    }
  }

  function renderTable() {
    var q = (searchInput.value || '').trim().toLowerCase();
    var list = allCompanies.filter(function (c) {
      var statusMatch = activeStatus === 'all' || c.approval_status === activeStatus;
      var textMatch =
        !q ||
        (c.company_name || '').toLowerCase().includes(q) ||
        (c.owner_name || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        String(c.phone || '').toLowerCase().includes(q) ||
        (c.city_state || '').toLowerCase().includes(q);
      return statusMatch && textMatch;
    });

    if (!list.length) {
      companiesBody.innerHTML =
        '<tr><td colspan="6" class="empty-cell">No registered companies match the filter.</td></tr>';
      return;
    }

    companiesBody.innerHTML = list
      .map(function (c) {
        var statusClass =
          c.approval_status === 'approved'
            ? 'badge-approved'
            : c.approval_status === 'rejected'
              ? 'badge-rejected'
              : 'badge-pending';
        var verifyTxt =
          (c.email_verified ? 'Email ✓' : 'Email Pending') +
          ' • ' +
          (c.phone_verified ? 'Contact Saved' : 'Unverified');
        var driveHtml = c.drive_folder_url
          ? '<a href="' +
            esc(c.drive_folder_url) +
            '" target="_blank" rel="noreferrer" class="btn btn-outline btn-xs">Open Drive ↗</a>'
          : '<span class="muted-xs">Not attached</span>';

        var isPrimary = c.id === 'company-super-travel';
        var actionButtons =
          '<button type="button" class="btn btn-outline btn-xs" data-act="view" data-id="' +
          esc(c.id) +
          '">Details</button>';
        if (!isPrimary) {
          if (c.approval_status !== 'approved') {
            actionButtons +=
              '<button type="button" class="btn btn-success btn-xs" data-act="approve" data-id="' +
              esc(c.id) +
              '">Approve</button>';
          }
          if (c.approval_status === 'pending') {
            actionButtons +=
              '<button type="button" class="btn btn-amber btn-xs" data-act="reject" data-id="' +
              esc(c.id) +
              '">Reject</button>';
          }
          if (c.approval_status === 'approved') {
            actionButtons +=
              '<button type="button" class="btn btn-outline btn-xs" data-act="' +
              (c.is_active ? 'disable' : 'enable') +
              '" data-id="' +
              esc(c.id) +
              '">' +
              (c.is_active ? 'Disable' : 'Enable') +
              '</button>';
          }
          actionButtons +=
            '<button type="button" class="btn btn-danger btn-xs" data-act="delete" data-id="' +
            esc(c.id) +
            '">Delete</button>';
        }

        return (
          '<tr>' +
          '<td><strong>' +
          esc(c.company_name) +
          '</strong><br><span class="muted-xs">Owner: ' +
          esc(c.owner_name || '-') +
          ' • ' +
          esc(c.city_state || '-') +
          '</span></td>' +
          '<td>' +
          esc(c.email) +
          '<br><span class="muted-xs">' +
          esc(c.phone) +
          '</span></td>' +
          '<td><span class="muted-xs">' +
          esc(verifyTxt) +
          '</span></td>' +
          '<td>' +
          driveHtml +
          '</td>' +
          '<td><span class="badge ' +
          statusClass +
          '">' +
          esc(c.approval_status) +
          '</span>' +
          (!c.is_active ? ' <span class="badge badge-disabled">Disabled</span>' : '') +
          '</td>' +
          '<td class="actions-cell">' +
          actionButtons +
          '</td>' +
          '</tr>'
        );
      })
      .join('');
  }

  function renderActiveUsers() {
    if (!activeUsersBody) return;
    var q = (userSearchInput ? userSearchInput.value : '').trim().toLowerCase();
    var list = activeUsersList.filter(function (u) {
      return (
        !q ||
        (u.full_name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.company_name || '').toLowerCase().includes(q) ||
        (u.role || '').toLowerCase().includes(q)
      );
    });
    if (!list.length) {
      activeUsersBody.innerHTML =
        '<tr><td colspan="5" class="empty-cell">No user sessions recorded yet.</td></tr>';
      return;
    }
    activeUsersBody.innerHTML = list
      .map(function (u) {
        var onlineBadge = u.is_online
          ? '<span class="badge badge-online">● Active Now</span>'
          : '<span class="badge badge-disabled">Offline</span>';
        return (
          '<tr>' +
          '<td><strong>' + esc(u.full_name) + '</strong><br><span class="muted-xs">' + esc(u.email) + ' (' + esc(u.role) + ')</span></td>' +
          '<td>' + esc(u.company_name) + '</td>' +
          '<td>' + onlineBadge + '</td>' +
          '<td>' + esc(fmtTime(u.session_started_at)) + '</td>' +
          '<td>' + esc(fmtTime(u.last_login_at)) + '</td>' +
          '</tr>'
        );
      })
      .join('');
  }

  function renderActivityLogs() {
    if (!activityBody) return;
    var q = (activitySearchInput ? activitySearchInput.value : '').trim().toLowerCase();
    var list = activityLogsList.filter(function (l) {
      return (
        !q ||
        (l.action || '').toLowerCase().includes(q) ||
        (l.company_name || '').toLowerCase().includes(q) ||
        (l.user_email || '').toLowerCase().includes(q) ||
        (l.details || '').toLowerCase().includes(q)
      );
    });
    if (!list.length) {
      activityBody.innerHTML =
        '<tr><td colspan="5" class="empty-cell">No activity logs yet. Actions appear here automatically.</td></tr>';
      return;
    }
    activityBody.innerHTML = list
      .map(function (l) {
        return (
          '<tr>' +
          '<td class="muted-xs">' + esc(fmtTime(l.created_at)) + '</td>' +
          '<td><strong>' + esc(l.company_name || '-') + '</strong></td>' +
          '<td>' + esc(l.user_email || '-') + '<br><span class="muted-xs">' + esc(l.user_role || '-') + '</span></td>' +
          '<td><span class="badge badge-action">' + esc(l.action) + '</span></td>' +
          '<td>' + esc(l.details || '-') + '</td>' +
          '</tr>'
        );
      })
      .join('');
  }

  document.getElementById('mainViewTabs').addEventListener('click', function (e) {
    var btn = e.target.closest('.view-tab[data-view]');
    if (!btn) return;
    activeView = btn.getAttribute('data-view');
    document.querySelectorAll('#mainViewTabs .view-tab').forEach(function (el) {
      el.classList.toggle('active', el === btn);
    });
    document.getElementById('panelCompanies').classList.toggle('hidden', activeView !== 'companies');
    document.getElementById('panelActiveUsers').classList.toggle('hidden', activeView !== 'activeUsers');
    document.getElementById('panelActivityLogs').classList.toggle('hidden', activeView !== 'activityLogs');
  });

  companiesBody.addEventListener('click', async function (e) {
    var btn = e.target.closest('button[data-act]');
    if (!btn) return;
    var act = btn.getAttribute('data-act');
    var id = btn.getAttribute('data-id');
    var company = allCompanies.find(function (x) {
      return x.id === id;
    });
    if (!company) return;

    if (act === 'view') {
      modalTitle.textContent = company.company_name;
      modalBody.innerHTML =
        '<p><strong>Owner:</strong> ' + esc(company.owner_name || '-') + '</p>' +
        '<p><strong>Email:</strong> ' + esc(company.email) + '</p>' +
        '<p><strong>Phone / WhatsApp:</strong> ' + esc(company.phone) + ' / ' + esc(company.whatsapp || '-') + '</p>' +
        '<p><strong>City / State:</strong> ' + esc(company.city_state || '-') + '</p>' +
        '<p><strong>Address:</strong> ' + esc(company.address || '-') + '</p>' +
        '<p><strong>Storage Mode:</strong> ' + esc(company.storage_mode) + '</p>' +
        '<p><strong>Google Drive Folder:</strong> ' +
        (company.drive_folder_url
          ? '<a href="' + esc(company.drive_folder_url) + '" target="_blank" rel="noreferrer">' + esc(company.drive_folder_url) + '</a>'
          : 'Not connected') +
        '</p>' +
        '<p><strong>Registered On:</strong> ' + esc(fmtTime(company.created_at)) + '</p>';
      detailModal.classList.remove('hidden');
      return;
    }

    if (act === 'delete') {
      if (!window.confirm('Delete agency "' + company.company_name + '" permanently?')) return;
      try {
        await api('/api/companies/' + encodeURIComponent(id), { method: 'DELETE' });
        toast('Agency deleted cleanly.');
        loadOverview();
      } catch (err) {
        toast(err.message, true);
      }
      return;
    }

    try {
      await api('/api/companies/' + encodeURIComponent(id) + '/status', {
        method: 'PATCH',
        body: JSON.stringify({ action: act }),
      });
      toast('Company ' + act + 'd successfully.');
      loadOverview();
    } catch (err) {
      toast(err.message, true);
    }
  });

  document.getElementById('closeModalBtn').addEventListener('click', function () {
    detailModal.classList.add('hidden');
  });

  document.getElementById('filterTabs').addEventListener('click', function (e) {
    var pill = e.target.closest('.pill[data-status]');
    if (!pill) return;
    activeStatus = pill.getAttribute('data-status');
    document.querySelectorAll('#filterTabs .pill').forEach(function (el) {
      el.classList.toggle('active', el === pill);
    });
    renderTable();
  });

  searchInput.addEventListener('input', renderTable);
  if (userSearchInput) userSearchInput.addEventListener('input', renderActiveUsers);
  if (activitySearchInput) activitySearchInput.addEventListener('input', renderActivityLogs);
  if (autoRefreshChk) autoRefreshChk.addEventListener('change', startAutoRefresh);
  document.getElementById('refreshBtn').addEventListener('click', function () {
    loadOverview(false);
  });

  document.getElementById('exportCsvBtn').addEventListener('click', function () {
    var cols = ['Company Name', 'Owner Name', 'Email', 'Phone', 'WhatsApp', 'City/State', 'Google Drive URL', 'Approval Status', 'Active', 'Created At'];
    var rows = allCompanies.map(function (c) {
      return [
        c.company_name,
        c.owner_name,
        c.email,
        c.phone,
        c.whatsapp,
        c.city_state,
        c.drive_folder_url,
        c.approval_status,
        c.is_active ? 'Yes' : 'No',
        c.created_at,
      ].map(function (v) {
        return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      }).join(',');
    });
    var csv = [cols.join(','), ...rows].join('\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'SuperTravel_Companies_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  if (apiBaseInput) {
    apiBaseInput.addEventListener('change', function () {
      apiBase = (apiBaseInput.value || DEFAULT_GAS_URL).trim().replace(/\/+$/, '');
      localStorage.setItem(STORAGE_KEY, apiBase);
      checkSetupStatus();
    });
  }

  loginForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    loginError.classList.add('hidden');
    apiBase = (apiBaseInput.value || DEFAULT_GAS_URL).trim().replace(/\/+$/, '');
    localStorage.setItem(STORAGE_KEY, apiBase);

    try {
      var res;
      if (needsSetupMode) {
        res = await api('/api/auth/setup', {
          method: 'POST',
          body: JSON.stringify({
            fullName: (fullNameInput.value || 'Tafazzul Aman').trim(),
            phone: (phoneInput.value || '').trim(),
            email: emailInput.value.trim(),
            password: passwordInput.value,
          }),
        });
        needsSetupMode = false;
        if (setupFields) setupFields.classList.add('hidden');
      } else {
        res = await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email: emailInput.value.trim(),
            password: passwordInput.value,
          }),
        });
      }
      if (!res.user || !res.user.is_platform_admin) {
        await api('/api/auth/logout', { method: 'POST' });
        showLogin('Access denied: Restricted to Platform Super Admin only.');
        return;
      }
      csrfToken = res.csrfToken || '';
      authToken = res.authToken || '';
      if (authToken) {
        sessionStorage.setItem(TOKEN_KEY, authToken);
      } else {
        sessionStorage.removeItem(TOKEN_KEY);
      }
      showConsole(res.user);
      loadOverview(false);
    } catch (err) {
      showLogin(err.message);
    }
  });

  document.getElementById('logoutBtn').addEventListener('click', async function () {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch (e) {}
    csrfToken = '';
    authToken = '';
    sessionStorage.removeItem(TOKEN_KEY);
    checkSetupStatus();
    showLogin('');
  });

  // Restore active Super Admin session if already logged in
  (async function init() {
    await checkSetupStatus();
    try {
      var s = await api('/api/auth/me');
      if (s.user && s.user.is_platform_admin) {
        csrfToken = s.csrfToken || '';
        showConsole(s.user);
        loadOverview(false);
      } else {
        showLogin('');
      }
    } catch (e) {
      showLogin('');
    }
  })();
})();
