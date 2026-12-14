(function () {
  var TOKEN_KEY = 'superadmin_auth_token';
  var DEFAULT_GAS_URL =
    'https://script.google.com/macros/s/AKfycbzJCw9wurGbCCfGNAkIXwDoPGTuFBEzHzPwct2_ATOrx7NsCtxusu0xYE13RPwyNofwsA/exec';

  var isLocalQuery = new URLSearchParams(window.location.search).get('local') === '1';
  var apiBase = isLocalQuery ? 'http://127.0.0.1:8787' : DEFAULT_GAS_URL;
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
      renderAnalyticsCharts(s);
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

  function renderAnalyticsCharts(summary) {
    var actWrap = document.getElementById('chartActivityWrap');
    var donutWrap = document.getElementById('chartDonutWrap');
    var actionsWrap = document.getElementById('chartActionsWrap');
    var citiesWrap = document.getElementById('chartCitiesWrap');
    var actBadge = document.getElementById('chartActivityBadge');
    var driveBadge = document.getElementById('chartDrivePctBadge');
    if (!actWrap || !donutWrap || !actionsWrap || !citiesWrap) return;

    // 1. 14-Day Activity + Agency Signup SVG Bar & Trend Graph
    var days = [];
    for (var d = 13; d >= 0; d--) {
      var dt = new Date(Date.now() - d * 86400000);
      var key = dt.toISOString().slice(0, 10);
      days.push({
        key: key,
        label: key.slice(5),
        events: 0,
        signups: 0,
      });
    }
    activityLogsList.forEach(function (l) {
      var k = String(l.created_at || '').slice(0, 10);
      var item = days.find(function (x) { return x.key === k; });
      if (item) item.events += 1;
    });
    allCompanies.forEach(function (c) {
      var k = String(c.created_at || '').slice(0, 10);
      var item = days.find(function (x) { return x.key === k; });
      if (item) item.signups += 1;
    });
    var totalEv14 = days.reduce(function (sum, x) { return sum + x.events; }, 0);
    if (actBadge) actBadge.textContent = totalEv14 + ' events (14d)';

    var maxEv = Math.max.apply(null, [1].concat(days.map(function (x) { return x.events + x.signups; })));
    var svgW = 320;
    var svgH = 128;
    var padX = 8;
    var colW = (svgW - padX * 2) / days.length;
    var barsHtml = days.map(function (item, idx) {
      var val = item.events + item.signups;
      var barH = Math.max(4, Math.round((val / maxEv) * 90));
      var x = Math.round(padX + idx * colW + 3);
      var y = 104 - barH;
      var w = Math.max(8, Math.round(colW - 6));
      var fill = val > 0 ? '#0f766e' : '#e2e8f0';
      return (
        '<g><title>' + esc(item.key) + ': ' + item.events + ' events, ' + item.signups + ' new agencies</title>' +
        '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + barH + '" rx="3" fill="' + fill + '"></rect>' +
        (idx % 3 === 0 ? '<text x="' + (x + w / 2) + '" y="120" font-size="8" text-anchor="middle" fill="#64748b">' + esc(item.label) + '</text>' : '') +
        '</g>'
      );
    }).join('');
    var linePts = days.map(function (item, idx) {
      var val = item.events + item.signups;
      var barH = Math.round((val / maxEv) * 90);
      var cx = Math.round(padX + idx * colW + colW / 2);
      var cy = Math.max(8, 104 - barH);
      return cx + ',' + cy;
    }).join(' ');

    actWrap.innerHTML =
      '<svg viewBox="0 0 ' + svgW + ' ' + svgH + '" style="width:100%;height:145px;display:block;">' +
      '<line x1="6" y1="104" x2="' + (svgW - 6) + '" y2="104" stroke="#e2e8f0" stroke-width="1"></line>' +
      barsHtml +
      '<polyline fill="none" stroke="#14b8a6" stroke-width="2" points="' + linePts + '"></polyline>' +
      '</svg>';

    // 2. Agency Status Donut Chart
    var total = Math.max(1, allCompanies.length);
    var approved = Number(summary.approvedCompanies || 0);
    var pending = Number(summary.pendingApprovals || 0);
    var rejected = Number(summary.rejectedCompanies || 0);
    var driveCount = Number(summary.driveLinkedCompanies || 0);
    var drivePct = allCompanies.length ? Math.round((driveCount / allCompanies.length) * 100) : 0;
    if (driveBadge) driveBadge.textContent = drivePct + '% Drive';

    var r = 42;
    var circ = 2 * Math.PI * r;
    var segs = [
      { label: 'Approved', count: approved, color: '#059669' },
      { label: 'Pending', count: pending, color: '#d97706' },
      { label: 'Rejected', count: rejected, color: '#e11d48' },
    ];
    var offset = 0;
    var ringsHtml = segs.map(function (seg) {
      var len = (seg.count / total) * circ;
      var el =
        '<circle cx="55" cy="55" r="' + r + '" fill="transparent" stroke="' + seg.color +
        '" stroke-width="14" stroke-dasharray="' + len.toFixed(2) + ' ' + circ.toFixed(2) +
        '" stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 55 55)"></circle>';
      offset += len;
      return el;
    }).join('');

    donutWrap.innerHTML =
      '<svg viewBox="0 0 110 110" style="width:118px;height:118px;flex-shrink:0;">' +
      '<circle cx="55" cy="55" r="' + r + '" fill="transparent" stroke="#f1f5f9" stroke-width="14"></circle>' +
      ringsHtml +
      '<text x="55" y="52" text-anchor="middle" font-size="16" font-weight="800" fill="#0f172a">' + allCompanies.length + '</text>' +
      '<text x="55" y="65" text-anchor="middle" font-size="8.5" font-weight="600" fill="#64748b">Agencies</text>' +
      '</svg>' +
      '<div class="legend-list">' +
      segs.map(function (s) {
        return (
          '<div class="legend-row"><span><span class="legend-dot" style="background:' + s.color + '"></span>' +
          s.label + '</span><strong>' + s.count + '</strong></div>'
        );
      }).join('') +
      '<div class="legend-row" style="border-top:1px solid #f1f5f9;padding-top:5px;"><span><span class="legend-dot" style="background:#0f766e"></span>Drive Linked</span><strong>' +
      driveCount + ' (' + drivePct + '%)</strong></div></div>';

    // 3. Top Live CRM Feature Usage
    var actionCounts = {};
    activityLogsList.forEach(function (l) {
      var k = String(l.action || 'ACTIVITY').replace(/_/g, ' ');
      actionCounts[k] = (actionCounts[k] || 0) + 1;
    });
    var topActions = Object.keys(actionCounts)
      .map(function (k) { return { name: k, count: actionCounts[k] }; })
      .sort(function (a, b) { return b.count - a.count; })
      .slice(0, 5);
    var maxAct = Math.max.apply(null, [1].concat(topActions.map(function (a) { return a.count; })));
    actionsWrap.innerHTML = topActions.length
      ? '<div class="bar-list">' + topActions.map(function (a) {
          var w = Math.max(8, Math.round((a.count / maxAct) * 100));
          return (
            '<div><div class="bar-item-head"><span>' + esc(a.name) + '</span><span>' + a.count +
            '</span></div><div class="bar-track"><div class="bar-fill" style="width:' + w + '%"></div></div></div>'
          );
        }).join('') + '</div>'
      : '<p class="muted-xs">Live CRM feature bars appear here as agencies generate quotes &amp; send WhatsApp.</p>';

    // 4. Top Cities / States Breakdown
    var cityCounts = {};
    allCompanies.forEach(function (c) {
      var raw = String(c.city_state || 'India').trim();
      var label = raw || 'India';
      cityCounts[label] = (cityCounts[label] || 0) + 1;
    });
    var topCities = Object.keys(cityCounts)
      .map(function (k) { return { name: k, count: cityCounts[k] }; })
      .sort(function (a, b) { return b.count - a.count; })
      .slice(0, 5);
    var maxCity = Math.max.apply(null, [1].concat(topCities.map(function (c) { return c.count; })));
    citiesWrap.innerHTML = topCities.length
      ? '<div class="bar-list">' + topCities.map(function (c) {
          var w = Math.max(10, Math.round((c.count / maxCity) * 100));
          return (
            '<div><div class="bar-item-head"><span>' + esc(c.name) + '</span><span>' + c.count + ' agency</span></div>' +
            '<div class="bar-track"><div class="bar-fill" style="width:' + w + '%;background:linear-gradient(90deg,#0284c7,#38bdf8)"></div></div></div>'
          );
        }).join('') + '</div>'
      : '<p class="muted-xs">No agencies listed yet.</p>';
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

  loginForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    loginError.classList.add('hidden');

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
