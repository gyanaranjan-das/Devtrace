const state = {
  token: localStorage.getItem('devtrace_token') || '',
  user: JSON.parse(localStorage.getItem('devtrace_user') || 'null'),
  authMode: 'login',
  issues: [],
  aiEnabled: false,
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

const checkAiStatus = async () => {
  try {
    const res = await api('/api/ai/status');
    state.aiEnabled = Boolean(res.data?.enabled);
    el('aiBadge').classList.toggle('hidden', !state.aiEnabled);
    if (state.aiEnabled) {
      el('aiBadge').title = `AI model: ${res.data.model}`;
    }
  } catch {
    state.aiEnabled = false;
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
  el('aiResultCard').classList.add('hidden');
  el('aiResultCard').innerHTML = '';
  el('aiPrompt').value = '';

  const showAi = state.aiEnabled && Boolean(state.token);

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
    el('aiDraftBox').classList.toggle('hidden', !showAi);
    el('aiActionsBar').classList.toggle('hidden', !showAi);
    el('aiSuggestFixBtn').classList.add('hidden');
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

  el('aiDraftBox').classList.add('hidden');
  el('aiActionsBar').classList.toggle('hidden', !showAi);
  el('aiSuggestFixBtn').classList.toggle('hidden', !showAi);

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

// AI actions
el('aiDraftBtn').addEventListener('click', async () => {
  const prompt = el('aiPrompt').value.trim();
  const errEl = el('issueError');
  errEl.classList.add('hidden');
  if (!prompt) {
    errEl.textContent = 'Enter a short description for AI to draft.';
    errEl.classList.remove('hidden');
    return;
  }

  const btn = el('aiDraftBtn');
  btn.disabled = true;
  btn.textContent = 'Drafting…';
  try {
    const res = await api('/api/ai/draft', {
      method: 'POST',
      body: JSON.stringify({ prompt }),
    });
    el('issueTitle').value = res.data.title || '';
    el('issueDescription').value = res.data.description || '';
    el('issueType').value = res.data.type || 'bug';
    showToast('AI draft populated.');
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Draft';
  }
});

el('aiTriageBtn').addEventListener('click', async () => {
  const title = el('issueTitle').value.trim();
  const description = el('issueDescription').value.trim();
  const excludeId = el('issueId').value ? Number(el('issueId').value) : undefined;
  const errEl = el('issueError');
  const card = el('aiResultCard');
  errEl.classList.add('hidden');

  if (!title && !description) {
    errEl.textContent = 'Add a title or description first.';
    errEl.classList.remove('hidden');
    return;
  }

  const btn = el('aiTriageBtn');
  btn.disabled = true;
  btn.textContent = 'Analyzing…';
  try {
    const res = await api('/api/ai/triage', {
      method: 'POST',
      body: JSON.stringify({ title, description, excludeId }),
    });
    const d = res.data;
    const dupHtml = d.duplicates?.length
      ? `<p><strong>Possible duplicates:</strong></p><ul>${d.duplicates
          .map(
            (dup) =>
              `<li><button type="button" class="ai-dup-link" data-open-id="${dup.id}">#${dup.id} ${escapeHtml(dup.title)}</button> — ${escapeHtml(dup.reason)}</li>`
          )
          .join('')}</ul>`
      : '<p>No likely duplicates found.</p>';

    card.innerHTML = `
      <div class="ai-result-meta">
        <span class="pill priority-${escapeHtml(d.priority)}">Priority: ${escapeHtml(d.priority)}</span>
        <span class="pill pill-${escapeHtml(d.suggestedType)}">Suggested: ${escapeHtml(formatLabel(d.suggestedType))}</span>
      </div>
      <p>${escapeHtml(d.summary)}</p>
      ${dupHtml}
    `;
    card.classList.remove('hidden');
    card.querySelectorAll('[data-open-id]').forEach((link) => {
      link.addEventListener('click', () => {
        const target = state.issues.find((i) => i.id === Number(link.dataset.openId));
        if (target) openIssueModal(target);
      });
    });
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = '✨ Analyze & check duplicates';
  }
});

el('aiSuggestFixBtn').addEventListener('click', async () => {
  const issueId = Number(el('issueId').value);
  const errEl = el('issueError');
  const card = el('aiResultCard');
  errEl.classList.add('hidden');
  if (!issueId) return;

  const btn = el('aiSuggestFixBtn');
  btn.disabled = true;
  btn.textContent = 'Thinking…';
  try {
    const res = await api('/api/ai/suggest-fix', {
      method: 'POST',
      body: JSON.stringify({ issueId }),
    });
    const d = res.data;
    const stepsHtml = d.steps?.length
      ? `<ol>${d.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol>`
      : '';
    card.innerHTML = `
      <span class="ai-label">Suggested fix / plan</span>
      <p>${escapeHtml(d.analysis)}</p>
      ${stepsHtml}
    `;
    card.classList.remove('hidden');
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = '✨ Suggest fix';
  }
});

// Init
updateAuthUI();
checkHealth();
checkAiStatus();
loadIssues();
