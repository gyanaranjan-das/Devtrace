const state = {
  token: localStorage.getItem('devtrace_token') || '',
  user: JSON.parse(localStorage.getItem('devtrace_user') || 'null'),
  authMode: 'login',
  issues: [],
};

const el = (id) => document.getElementById(id);

const showToast = (msg) => {
  const toast = el('toast');
  toast.textContent = msg;
  toast.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => toast.classList.add('hidden'), 2800);
};

const api = async (path, options = {}) => {
  const headers = { ...(options.headers || {}) };
  if (options.body) headers['Content-Type'] = 'application/json';
  if (state.token) headers.Authorization = `Bearer ${state.token}`;

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || `Request failed (${res.status})`);
  }
  return data;
};

const formatLabel = (str) =>
  String(str || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

const formatDate = (iso) => {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const escapeHtml = (str) =>
  String(str || '').replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])
  );

const updateAuthUI = () => {
  const loggedIn = Boolean(state.token && state.user);
  el('authGuest').classList.toggle('hidden', loggedIn);
  el('authUser').classList.toggle('hidden', !loggedIn);

  if (loggedIn) {
    el('userName').textContent = state.user.name || state.user.email;
    const roleEl = el('userRole');
    roleEl.textContent = state.user.role;
    roleEl.classList.toggle('maintainer', state.user.role === 'maintainer');
  }
};

const openModal = (id) => el(id).classList.remove('hidden');
const closeModal = (id) => el(id).classList.add('hidden');

const setAuthMode = (mode) => {
  state.authMode = mode;
  const isSignup = mode === 'signup';
  el('tabLogin').classList.toggle('active', !isSignup);
  el('tabSignup').classList.toggle('active', isSignup);
  el('signupOnlyFields').classList.toggle('hidden', !isSignup);
  el('authSubmitBtn').textContent = isSignup ? 'Create account' : 'Log in';
  el('authError').classList.add('hidden');
  el('authName').required = isSignup;
};

const checkHealth = async () => {
  const badge = el('healthBadge');
  try {
    await api('/health');
    badge.className = 'health-badge ok';
    el('healthText').textContent = 'API Online';
  } catch {
    badge.className = 'health-badge down';
    el('healthText').textContent = 'API Offline';
  }
};

const updateStats = (issues) => {
  el('statTotal').textContent = issues.length;
  el('statOpen').textContent = issues.filter((i) => i.status === 'open').length;
  el('statProgress').textContent = issues.filter((i) => i.status === 'in_progress').length;
  el('statResolved').textContent = issues.filter((i) => i.status === 'resolved').length;
};

const renderIssues = () => {
  const container = el('issuesList');
  if (!state.issues.length) {
    container.innerHTML =
      '<div class="empty-state">No issues match the current filters. Create the first one!</div>';
    return;
  }

  container.innerHTML = state.issues
    .map(
      (issue) => `
      <article class="issue-card" data-id="${issue.id}">
        <div class="issue-top">
          <h3 class="issue-title">#${issue.id} · ${escapeHtml(issue.title)}</h3>
          <div class="issue-badges">
            <span class="pill pill-${escapeHtml(issue.type)}">${escapeHtml(formatLabel(issue.type))}</span>
            <span class="pill pill-${escapeHtml(issue.status)}">${escapeHtml(formatLabel(issue.status))}</span>
          </div>
        </div>
        <p class="issue-desc">${escapeHtml(issue.description)}</p>
        <div class="issue-meta">
          <span>Reported by ${escapeHtml(issue.reporter?.name || 'Unknown')}</span>
          <span>${formatDate(issue.created_at)}</span>
        </div>
      </article>
    `
    )
    .join('');

  container.querySelectorAll('.issue-card').forEach((card) => {
    card.addEventListener('click', () => {
      const issue = state.issues.find((i) => i.id === Number(card.dataset.id));
      if (issue) openIssueModal(issue);
    });
  });
};

const loadIssues = async () => {
  const params = new URLSearchParams();
  const type = el('filterType').value;
  const status = el('filterStatus').value;
  const sort = el('filterSort').value;
  if (type) params.set('type', type);
  if (status) params.set('status', status);
  if (sort) params.set('sort', sort);

  try {
    const res = await api(`/api/issues?${params.toString()}`);
    state.issues = res.data || [];
    updateStats(state.issues);
    renderIssues();
  } catch (err) {
    el('issuesList').innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
  }
};

const openIssueModal = (issue = null) => {
  const errEl = el('issueError');
  errEl.classList.add('hidden');

  if (!issue) {
    if (!state.token) {
      setAuthMode('login');
      openModal('authModal');
      showToast('Please log in to create an issue.');
      return;
    }
    el('issueModalTitle').textContent = 'New issue';
    el('issueId').value = '';
    el('issueTitle').value = '';
    el('issueDescription').value = '';
    el('issueType').value = 'bug';
    el('issueStatusField').classList.add('hidden');
    el('deleteIssueBtn').classList.add('hidden');
    el('issueSubmitBtn').textContent = 'Create issue';
    el('issueSubmitBtn').classList.remove('hidden');
    ['issueTitle', 'issueDescription', 'issueType'].forEach((id) => (el(id).disabled = false));
    openModal('issueModal');
    return;
  }

  const isMaintainer = state.user?.role === 'maintainer';
  const isOwner = state.user && issue.reporter && issue.reporter.id === state.user.id;
  const canEdit = isMaintainer || (isOwner && issue.status === 'open');

  el('issueModalTitle').textContent = canEdit ? `Edit issue #${issue.id}` : `Issue #${issue.id}`;
  el('issueId').value = issue.id;
  el('issueTitle').value = issue.title;
  el('issueDescription').value = issue.description;
  el('issueType').value = issue.type;
  el('issueStatus').value = issue.status;

  el('issueStatusField').classList.remove('hidden');
  el('issueStatus').disabled = !isMaintainer;
  el('issueTitle').disabled = !canEdit;
  el('issueDescription').disabled = !canEdit;
  el('issueType').disabled = !canEdit;

  el('issueSubmitBtn').textContent = 'Save changes';
  el('issueSubmitBtn').classList.toggle('hidden', !canEdit);
  el('deleteIssueBtn').classList.toggle('hidden', !isMaintainer);

  openModal('issueModal');
};

// Event bindings
document.querySelectorAll('[data-close]').forEach((node) => {
  node.addEventListener('click', () => closeModal(node.dataset.close));
});

el('openLoginBtn').addEventListener('click', () => {
  setAuthMode('login');
  openModal('authModal');
});

el('openSignupBtn').addEventListener('click', () => {
  setAuthMode('signup');
  openModal('authModal');
});

el('tabLogin').addEventListener('click', () => setAuthMode('login'));
el('tabSignup').addEventListener('click', () => setAuthMode('signup'));

el('logoutBtn').addEventListener('click', () => {
  state.token = '';
  state.user = null;
  localStorage.removeItem('devtrace_token');
  localStorage.removeItem('devtrace_user');
  updateAuthUI();
  showToast('Logged out.');
});

el('authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = el('authError');
  errEl.classList.add('hidden');

  const email = el('authEmail').value.trim();
  const password = el('authPassword').value;

  try {
    if (state.authMode === 'signup') {
      const name = el('authName').value.trim();
      const role = el('authRole').value;
      await api('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, role }),
      });
    }

    const session = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });

    state.token = session.data.token;
    state.user = session.data.user;
    localStorage.setItem('devtrace_token', state.token);
    localStorage.setItem('devtrace_user', JSON.stringify(state.user));
    updateAuthUI();
    closeModal('authModal');
    el('authForm').reset();
    showToast(`Signed in as ${state.user.name || state.user.email}`);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

el('newIssueBtn').addEventListener('click', () => openIssueModal(null));
el('filterType').addEventListener('change', loadIssues);
el('filterStatus').addEventListener('change', loadIssues);
el('filterSort').addEventListener('change', loadIssues);

el('issueForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = el('issueError');
  errEl.classList.add('hidden');

  const id = el('issueId').value;
  const payload = {
    title: el('issueTitle').value.trim(),
    description: el('issueDescription').value.trim(),
    type: el('issueType').value,
  };
  if (id && state.user?.role === 'maintainer') {
    payload.status = el('issueStatus').value;
  }

  try {
    if (id) {
      await api(`/api/issues/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      showToast(`Updated issue #${id}`);
    } else {
      await api('/api/issues', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showToast('Issue created.');
    }
    closeModal('issueModal');
    await loadIssues();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

el('deleteIssueBtn').addEventListener('click', async () => {
  const id = el('issueId').value;
  if (!id) return;
  try {
    await api(`/api/issues/${id}`, { method: 'DELETE' });
    closeModal('issueModal');
    showToast(`Deleted issue #${id}`);
    await loadIssues();
  } catch (err) {
    const errEl = el('issueError');
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

// Init
updateAuthUI();
checkHealth();
loadIssues();
