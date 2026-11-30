(function () {
  const TOKEN_KEY = 'portfolio_owner_token';
  const STATIC_AUTH_KEY = 'portfolio_static_auth';
  const STATIC_DATA_KEY = 'portfolio_static_data';
  const STATIC_OTP_KEY = 'portfolio_static_otp';
  const GH_CONFIG_KEY = 'portfolio_github_sync';
  const API_BASE = window.location.protocol === 'file:' ? 'http://localhost:3000' : '';

  let backendMode = 'server'; // 'server' | 'github-pages'
  let portfolioData = null;
  let authConfig = { authMode: 'email_password' };
  let activeLoginMethod = 'email_password';
  let otpTimerInterval = null;

  const loginView = document.getElementById('login-view');
  const dashboardView = document.getElementById('dashboard-view');
  const logoutBtn = document.getElementById('logout-btn');
  const loginForm = document.getElementById('login-form');
  const loginError = document.getElementById('login-error');
  const loginNotice = document.getElementById('login-notice');
  const toastBar = document.getElementById('toast-bar');
  const envPill = document.getElementById('env-status-pill');

  // Optical Illusion Page Transition handler
  const illusionOverlay = document.getElementById('page-illusion-overlay');
  if (illusionOverlay) {
    requestAnimationFrame(() => {
      setTimeout(() => {
        illusionOverlay.classList.remove('is-entering');
        illusionOverlay.classList.add('is-revealed');
      }, 60);
    });
    document.querySelectorAll('a[data-illusion-link]').forEach(link => {
      link.addEventListener('click', (e) => {
        const href = link.getAttribute('href');
        if (!href) return;
        e.preventDefault();
        illusionOverlay.classList.remove('is-revealed');
        illusionOverlay.classList.add('is-leaving');
        setTimeout(() => {
          window.location.href = href;
        }, 520);
      });
    });
  }

  function showToast(msg) {
    toastBar.textContent = msg;
    toastBar.style.display = 'block';
    setTimeout(() => {
      toastBar.style.display = 'none';
    }, 3200);
  }

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function sha256Hex(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  async function getStaticAuth() {
    const raw = localStorage.getItem(STATIC_AUTH_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed.email === 'anunay@portfolio.local') {
          parsed.email = 'anunaybrini@gmail.com';
          parsed.phone = '+918714422410';
          localStorage.setItem(STATIC_AUTH_KEY, JSON.stringify(parsed));
        }
        return parsed;
      } catch {}
    }
    const defaultHash = await sha256Hex('Anunay@2026');
    const initial = {
      email: 'anunaybrini@gmail.com',
      phone: '+918714422410',
      passwordHash: defaultHash,
      authMode: 'email_password',
      smsWebhookUrl: ''
    };
    localStorage.setItem(STATIC_AUTH_KEY, JSON.stringify(initial));
    return initial;
  }

  function getGitHubSyncConfig() {
    try {
      return JSON.parse(localStorage.getItem(GH_CONFIG_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function saveGitHubSyncConfig(cfg) {
    localStorage.setItem(GH_CONFIG_KEY, JSON.stringify(cfg));
  }

  async function githubCommitFile(filePath, contentBase64, commitMessage) {
    const cfg = getGitHubSyncConfig();
    if (!cfg.token) return false;
    const repo = cfg.repo || 'anunayera-developer/Portfolio';
    const branch = cfg.branch || 'main';
    const apiUrl = `https://api.github.com/repos/${repo}/contents/${filePath}`;

    let sha = undefined;
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, {
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: 'application/vnd.github+json'
      }
    });
    if (getRes.ok) {
      const existing = await getRes.json();
      sha = existing.sha;
    }

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: commitMessage,
        content: contentBase64,
        branch,
        ...(sha ? { sha } : {})
      })
    });
    if (!putRes.ok) {
      const err = await putRes.json().catch(() => ({}));
      throw new Error(err.message || `GitHub sync failed (${putRes.status})`);
    }
    return true;
  }

  async function persistStaticPortfolio(commitMessage) {
    localStorage.setItem(STATIC_DATA_KEY, JSON.stringify(portfolioData));
    const cfg = getGitHubSyncConfig();
    if (cfg.token) {
      const jsonStr = JSON.stringify(portfolioData, null, 2);
      const b64 = btoa(unescape(encodeURIComponent(jsonStr)));
      await githubCommitFile('data/portfolio.json', b64, commitMessage || 'Update portfolio data from Studio CMS');
      showToast('Saved and published to GitHub!');
    } else {
      showToast('Saved locally. Add GitHub Token in Login & Security to auto-publish to GitHub Pages.');
    }
  }

  async function api(url, options = {}) {
    if (backendMode === 'github-pages') {
      return handleStaticApi(url, options);
    }

    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    const token = getToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    let res;
    try {
      res = await fetch(`${API_BASE}${url}`, { ...options, headers });
    } catch {
      throw new Error('Backend server is unreachable.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  async function handleStaticApi(url, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const body = options.body ? JSON.parse(options.body) : {};

    if (url === '/api/auth/config' && method === 'GET') {
      const a = await getStaticAuth();
      return {
        authMode: a.authMode,
        emailHint: a.email,
        phoneHint: a.phone
      };
    }

    if (url === '/api/auth/send-otp' && method === 'POST') {
      const a = await getStaticAuth();
      const norm = s => String(s || '').replace(/[\s\-()]/g, '').trim();
      if (!norm(body.phone) || norm(body.phone) !== norm(a.phone)) {
        throw new Error('Phone number does not match the owner account.');
      }
      const code = String(Math.floor(100000 + Math.random() * 900000));
      sessionStorage.setItem(STATIC_OTP_KEY, JSON.stringify({ code, exp: Date.now() + 5 * 60 * 1000 }));
      if (a.smsWebhookUrl) {
        try {
          await fetch(a.smsWebhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone: a.phone, otp: code })
          });
        } catch {}
      }
      return { ok: true, localPreviewOtp: code };
    }

    if (url === '/api/auth/login' && method === 'POST') {
      const a = await getStaticAuth();
      const requestedMethod = body.method || a.authMode || 'email_password';
      const mode = a.authMode === 'both' ? 'both' : requestedMethod;

      const emailOk = String(body.email || '').trim().toLowerCase() === a.email.trim().toLowerCase();
      const norm = s => String(s || '').replace(/[\s\-()]/g, '').trim();
      const phoneOk = norm(body.phone) === norm(a.phone);
      const passHash = await sha256Hex(body.password || '');
      const passOk = passHash === a.passwordHash;

      let otpRecord = null;
      try {
        otpRecord = JSON.parse(sessionStorage.getItem(STATIC_OTP_KEY) || 'null');
      } catch {}
      const otpOk = otpRecord && Date.now() <= otpRecord.exp && String(body.otp || '').trim() === otpRecord.code;

      if (mode === 'email_password') {
        if (!emailOk) throw new Error('Owner email does not match.');
        if (!passOk) throw new Error('Incorrect password.');
      } else if (mode === 'phone_otp') {
        if (!phoneOk) throw new Error('Phone number does not match owner account.');
        if (!otpOk) throw new Error('Invalid or expired OTP code. Click Send OTP first.');
      } else {
        if (!emailOk && !phoneOk) throw new Error('Owner email or phone does not match.');
        if (!passOk) throw new Error('Incorrect password.');
        if (!otpOk) throw new Error('Invalid or expired OTP code.');
      }

      sessionStorage.removeItem(STATIC_OTP_KEY);
      return { ok: true, token: 'static-owner-session' };
    }

    if (url === '/api/auth/me' && method === 'GET') {
      if (getToken() !== 'static-owner-session') throw new Error('Unauthorized');
      const a = await getStaticAuth();
      return {
        ok: true,
        email: a.email,
        phone: a.phone,
        authMode: a.authMode,
        smsWebhookUrl: a.smsWebhookUrl || ''
      };
    }

    if (url === '/api/auth/settings' && method === 'POST') {
      const a = await getStaticAuth();
      if (body.email) a.email = String(body.email).trim();
      if (body.phone !== undefined) a.phone = String(body.phone).trim();
      if (['email_password', 'phone_otp', 'both'].includes(body.authMode)) a.authMode = body.authMode;
      if (body.smsWebhookUrl !== undefined) a.smsWebhookUrl = String(body.smsWebhookUrl).trim();
      if (body.newPassword && body.newPassword.length >= 6) {
        a.passwordHash = await sha256Hex(body.newPassword);
      }
      localStorage.setItem(STATIC_AUTH_KEY, JSON.stringify(a));
      return { ok: true, ...a };
    }

    if (url === '/api/portfolio' && method === 'GET') {
      const cached = localStorage.getItem(STATIC_DATA_KEY);
      if (cached) {
        try {
          return JSON.parse(cached);
        } catch {}
      }
      const res = await fetch('data/portfolio.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('Could not load data/portfolio.json');
      const json = await res.json();
      localStorage.setItem(STATIC_DATA_KEY, JSON.stringify(json));
      return json;
    }

    if (url === '/api/upload' && method === 'POST') {
      const match = String(body.dataUrl || '').match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
      if (!match) throw new Error('Invalid image format.');
      const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
      const filePath = `images/uploads/${Date.now()}.${ext}`;
      const cfg = getGitHubSyncConfig();
      if (cfg.token) {
        await githubCommitFile(filePath, match[2], `Upload image ${filePath}`);
        return { ok: true, url: filePath };
      }
      return { ok: true, url: body.dataUrl };
    }

    if (url === '/api/portfolio/profile' && method === 'PUT') {
      portfolioData.profile = { ...portfolioData.profile, ...body };
      await persistStaticPortfolio('Update profile details');
      return { ok: true };
    }

    if (url === '/api/projects' && method === 'POST') {
      const newProj = {
        id: `proj-${Date.now()}`,
        category: body.category || 'Web Development',
        title: body.title || 'Untitled Project',
        description: body.description || '',
        image: body.image || 'images/project_gym.jpg',
        focusTitle: body.focusTitle || 'Focus Areas:',
        focusTags: Array.isArray(body.focusTags) ? body.focusTags : [],
        techStack: body.techStack || '',
        repoUrl: body.repoUrl || '',
        liveUrl: body.liveUrl || ''
      };
      portfolioData.projects.unshift(newProj);
      await persistStaticPortfolio(`Add project: ${newProj.title}`);
      return { ok: true, project: newProj };
    }

    if (url === '/api/projects/reorder' && method === 'PUT') {
      const ids = Array.isArray(body.ids) ? body.ids : [];
      const byId = new Map(portfolioData.projects.map(p => [p.id, p]));
      const reordered = [];
      ids.forEach(id => {
        if (byId.has(id)) {
          reordered.push(byId.get(id));
          byId.delete(id);
        }
      });
      byId.forEach(p => reordered.push(p));
      portfolioData.projects = reordered;
      await persistStaticPortfolio('Reorder projects');
      return { ok: true };
    }

    if (url.startsWith('/api/projects/') && method === 'PUT') {
      const id = url.split('/').pop();
      const idx = portfolioData.projects.findIndex(p => p.id === id);
      if (idx !== -1) portfolioData.projects[idx] = { ...portfolioData.projects[idx], ...body, id };
      await persistStaticPortfolio('Update project');
      return { ok: true };
    }

    if (url.startsWith('/api/projects/') && method === 'DELETE') {
      const id = url.split('/').pop();
      portfolioData.projects = portfolioData.projects.filter(p => p.id !== id);
      await persistStaticPortfolio('Delete project');
      return { ok: true };
    }

    if (url === '/api/journey' && method === 'POST') {
      const newItem = {
        id: `role-${Date.now()}`,
        number: body.number || String(portfolioData.journey.length + 1).padStart(2, '0'),
        title: body.title || '',
        description: body.description || '',
        company: body.company || '',
        period: body.period || ''
      };
      portfolioData.journey.unshift(newItem);
      await persistStaticPortfolio('Add role/journey item');
      return { ok: true };
    }

    if (url.startsWith('/api/journey/') && method === 'PUT') {
      const id = url.split('/').pop();
      const idx = portfolioData.journey.findIndex(j => j.id === id);
      if (idx !== -1) portfolioData.journey[idx] = { ...portfolioData.journey[idx], ...body, id };
      await persistStaticPortfolio('Update role/journey item');
      return { ok: true };
    }

    if (url.startsWith('/api/journey/') && method === 'DELETE') {
      const id = url.split('/').pop();
      portfolioData.journey = portfolioData.journey.filter(j => j.id !== id);
      await persistStaticPortfolio('Delete role/journey item');
      return { ok: true };
    }

    if (url === '/api/achievements' && method === 'POST') {
      if (!Array.isArray(portfolioData.achievements)) portfolioData.achievements = [];
      portfolioData.achievements.unshift({ id: `ach-${Date.now()}`, ...body });
      await persistStaticPortfolio('Add achievement');
      return { ok: true };
    }

    if (url.startsWith('/api/achievements/') && method === 'PUT') {
      const id = url.split('/').pop();
      const idx = (portfolioData.achievements || []).findIndex(a => a.id === id);
      if (idx !== -1) portfolioData.achievements[idx] = { ...portfolioData.achievements[idx], ...body, id };
      await persistStaticPortfolio('Update achievement');
      return { ok: true };
    }

    if (url.startsWith('/api/achievements/') && method === 'DELETE') {
      const id = url.split('/').pop();
      portfolioData.achievements = (portfolioData.achievements || []).filter(a => a.id !== id);
      await persistStaticPortfolio('Delete achievement');
      return { ok: true };
    }

    if (url === '/api/interests' && method === 'POST') {
      if (!Array.isArray(portfolioData.interests)) portfolioData.interests = [];
      portfolioData.interests.push({ id: `int-${Date.now()}`, ...body });
      await persistStaticPortfolio('Add technical interest');
      return { ok: true };
    }

    if (url.startsWith('/api/interests/') && method === 'PUT') {
      const id = url.split('/').pop();
      const idx = (portfolioData.interests || []).findIndex(i => i.id === id);
      if (idx !== -1) portfolioData.interests[idx] = { ...portfolioData.interests[idx], ...body, id };
      await persistStaticPortfolio('Update technical interest');
      return { ok: true };
    }

    if (url.startsWith('/api/interests/') && method === 'DELETE') {
      const id = url.split('/').pop();
      portfolioData.interests = (portfolioData.interests || []).filter(i => i.id !== id);
      await persistStaticPortfolio('Delete technical interest');
      return { ok: true };
    }

    if (url === '/api/messages' && method === 'GET') {
      return [];
    }

    return { ok: true };
  }

  function configureLoginFields(mode) {
    activeLoginMethod = mode;
    const emailWrap = document.getElementById('field-email-wrap');
    const phoneWrap = document.getElementById('field-phone-wrap');
    const otpWrap = document.getElementById('field-otp-wrap');
    const passWrap = document.getElementById('field-password-wrap');
    const desc = document.getElementById('auth-mode-desc');
    const methodTabs = document.getElementById('login-method-tabs');

    if (authConfig.authMode === 'both') {
      if (methodTabs) methodTabs.style.display = 'none';
    } else if (backendMode === 'github-pages') {
      if (methodTabs) methodTabs.style.display = 'grid';
    } else {
      // On local Node server, show method tabs only if OTP isn't locked out
      if (methodTabs) methodTabs.style.display = authConfig.authMode === 'email_password' ? 'none' : 'grid';
    }

    document.querySelectorAll('.method-tab').forEach(t => {
      t.classList.toggle('active', t.dataset.method === mode);
    });

    if (mode === 'email_password') {
      emailWrap.style.display = 'flex';
      phoneWrap.style.display = 'none';
      otpWrap.style.display = 'none';
      passWrap.style.display = 'flex';
      desc.textContent = `Sign in with owner email (${authConfig.emailHint || ''}) and password.`;
    } else if (mode === 'phone_otp') {
      emailWrap.style.display = 'none';
      phoneWrap.style.display = 'flex';
      otpWrap.style.display = 'flex';
      passWrap.style.display = 'none';
      desc.textContent = `Sign in with owner phone (${authConfig.phoneHint || ''}) and 6-digit OTP.`;
    } else {
      emailWrap.style.display = 'flex';
      phoneWrap.style.display = 'flex';
      otpWrap.style.display = 'flex';
      passWrap.style.display = 'flex';
      desc.textContent = 'Two-factor mode: enter email or phone, password, and 6-digit OTP.';
    }
  }

  function startOtpCountdown(seconds = 300) {
    if (otpTimerInterval) clearInterval(otpTimerInterval);
    const el = document.getElementById('otp-countdown');
    if (!el) return;
    let remaining = seconds;
    const render = () => {
      const m = String(Math.floor(remaining / 60)).padStart(2, '0');
      const s = String(remaining % 60).padStart(2, '0');
      el.textContent = remaining > 0 ? `Expires in ${m}:${s}` : 'OTP Expired';
    };
    render();
    otpTimerInterval = setInterval(() => {
      remaining--;
      render();
      if (remaining <= 0) clearInterval(otpTimerInterval);
    }, 1000);
  }

  async function init() {
    try {
      const probe = await fetch(`${API_BASE}/api/auth/config`, { cache: 'no-store' });
      const contentType = probe.headers.get('content-type') || '';
      if (probe.ok && contentType.includes('application/json')) {
        backendMode = 'server';
        authConfig = await probe.json();
        if (envPill) {
          envPill.textContent = 'LOCAL SERVER';
          envPill.classList.add('is-live');
        }
      } else {
        backendMode = 'github-pages';
        authConfig = await handleStaticApi('/api/auth/config');
        if (envPill) envPill.textContent = 'GITHUB PAGES MODE';
      }
    } catch {
      backendMode = 'github-pages';
      authConfig = await handleStaticApi('/api/auth/config');
      if (envPill) envPill.textContent = 'GITHUB PAGES MODE';
    }

    const resetRow = document.getElementById('reset-helper-row');
    if (resetRow) {
      resetRow.style.display = backendMode === 'github-pages' ? 'block' : 'none';
    }

    configureLoginFields(authConfig.authMode);

    if (getToken()) {
      try {
        const me = await api('/api/auth/me');
        enterDashboard(me);
        return;
      } catch {
        localStorage.removeItem(TOKEN_KEY);
      }
    }
    loginView.style.display = 'flex';
    dashboardView.style.display = 'none';
    logoutBtn.style.display = 'none';
  }

  // Method tab switching
  document.querySelectorAll('.method-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      loginError.style.display = 'none';
      loginNotice.style.display = 'none';
      configureLoginFields(tab.dataset.method);
    });
  });

  // Password visibility toggle
  const togglePassBtn = document.getElementById('toggle-pass-btn');
  if (togglePassBtn) {
    togglePassBtn.addEventListener('click', () => {
      const inp = document.getElementById('login-password');
      if (!inp) return;
      const isPass = inp.type === 'password';
      inp.type = isPass ? 'text' : 'password';
      togglePassBtn.textContent = isPass ? 'Hide' : 'Show';
    });
  }

  // Reset local GitHub Pages credentials helper
  const resetCredBtn = document.getElementById('toggle-reset-btn');
  if (resetCredBtn) {
    resetCredBtn.addEventListener('click', async () => {
      if (backendMode !== 'github-pages') return;
      localStorage.removeItem(STATIC_AUTH_KEY);
      sessionStorage.removeItem(STATIC_OTP_KEY);
      await getStaticAuth();
      loginError.style.display = 'none';
      loginNotice.textContent = 'Reset complete. Use anunaybrini@gmail.com and default password Anunay@2026 (or Phone OTP with +918714422410).';
      loginNotice.style.display = 'block';
    });
  }

  document.getElementById('send-otp-btn').addEventListener('click', async () => {
    loginError.style.display = 'none';
    loginNotice.style.display = 'none';
    const phone = document.getElementById('login-phone').value.trim();
    try {
      const res = await api('/api/auth/send-otp', {
        method: 'POST',
        body: JSON.stringify({ phone })
      });
      startOtpCountdown(300);
      if (res.localPreviewOtp) {
        loginNotice.textContent = `OTP generated: ${res.localPreviewOtp} (valid for 5 minutes)`;
      } else {
        loginNotice.textContent = res.message || 'OTP sent to your phone.';
      }
      loginNotice.style.display = 'block';
    } catch (err) {
      loginError.textContent = err.message;
      loginError.style.display = 'block';
    }
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.style.display = 'none';
    const payload = {
      method: activeLoginMethod,
      email: document.getElementById('login-email').value.trim(),
      phone: document.getElementById('login-phone').value.trim(),
      otp: document.getElementById('login-otp').value.trim(),
      password: document.getElementById('login-password').value
    };
    try {
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      localStorage.setItem(TOKEN_KEY, res.token);
      const me = await api('/api/auth/me');
      enterDashboard(me);
    } catch (err) {
      loginError.textContent = err.message;
      loginError.style.display = 'block';
    }
  });

  logoutBtn.addEventListener('click', () => {
    localStorage.removeItem(TOKEN_KEY);
    window.location.reload();
  });

  async function enterDashboard(me) {
    loginView.style.display = 'none';
    dashboardView.style.display = 'block';
    logoutBtn.style.display = 'inline-flex';

    document.getElementById('sec-mode').value = me.authMode || 'email_password';
    document.getElementById('sec-email').value = me.email || '';
    document.getElementById('sec-phone').value = me.phone || '';
    document.getElementById('sec-webhook').value = me.smsWebhookUrl || '';

    const ghCfg = getGitHubSyncConfig();
    if (document.getElementById('sec-gh-token')) {
      document.getElementById('sec-gh-token').value = ghCfg.token || '';
      document.getElementById('sec-gh-repo').value = ghCfg.repo || 'anunayera-developer/Portfolio';
      document.getElementById('sec-gh-branch').value = ghCfg.branch || 'main';
    }

    await loadAllData();
  }

  function updateSummaryStats() {
    if (!portfolioData) return;
    const pCount = document.getElementById('stat-projects-count');
    const jCount = document.getElementById('stat-journey-count');
    const aCount = document.getElementById('stat-achievements-count');
    const sCount = document.getElementById('stat-skills-count');
    if (pCount) pCount.textContent = (portfolioData.projects || []).length;
    if (jCount) jCount.textContent = (portfolioData.journey || []).length;
    if (aCount) aCount.textContent = (portfolioData.achievements || []).length;
    if (sCount) sCount.textContent = ((portfolioData.profile && portfolioData.profile.skills) || []).length;
  }

  async function loadAllData() {
    portfolioData = await api('/api/portfolio');
    updateSummaryStats();
    renderProjects();
    renderJourney();
    renderAchievements();
    renderInterests();
    fillProfileForm();
    loadMessages();
  }

  // Tabs
  document.querySelectorAll('.admin-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
    });
  });

  // Image Upload & Drag-and-Drop Helper
  async function uploadImageFile(file, targetInput, previewImg) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('Please select a valid image file.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await api('/api/upload', {
          method: 'POST',
          body: JSON.stringify({ filename: file.name, dataUrl: reader.result })
        });
        targetInput.value = res.url;
        if (previewImg) {
          previewImg.src = reader.result;
          previewImg.style.display = 'block';
        }
        showToast('Image ready.');
      } catch (err) {
        showToast(err.message);
      }
    };
    reader.readAsDataURL(file);
  }

  function updatePreview(previewImg, pathVal) {
    if (!previewImg) return;
    if (pathVal) {
      previewImg.src = pathVal;
      previewImg.style.display = 'block';
    } else {
      previewImg.style.display = 'none';
    }
  }

  const projDropzone = document.getElementById('proj-dropzone');
  const projFileInput = document.getElementById('proj-image-file');
  const projImageInput = document.getElementById('proj-image');
  const projPreview = document.getElementById('proj-image-preview');

  if (projDropzone && projFileInput && projImageInput) {
    projDropzone.addEventListener('click', () => projFileInput.click());
    projDropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        projFileInput.click();
      }
    });
    ['dragenter', 'dragover'].forEach(evt => {
      projDropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        projDropzone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach(evt => {
      projDropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        projDropzone.classList.remove('is-dragover');
      });
    });
    projDropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) uploadImageFile(file, projImageInput, projPreview);
    });
    projFileInput.addEventListener('change', function () {
      const file = this.files && this.files[0];
      if (file) uploadImageFile(file, projImageInput, projPreview);
    });
    projImageInput.addEventListener('input', () => updatePreview(projPreview, projImageInput.value.trim()));
  }

  document.getElementById('prof-image-file').addEventListener('change', function () {
    const file = this.files && this.files[0];
    if (file) uploadImageFile(file, document.getElementById('prof-hero-image'));
  });

  // ---- PROJECTS ----
  let draggedProjectId = null;

  function renderProjects() {
    const container = document.getElementById('projects-list');
    container.innerHTML = '';
    (portfolioData.projects || []).forEach(p => {
      const row = document.createElement('div');
      row.className = 'item-row';
      row.setAttribute('draggable', 'true');
      row.dataset.projId = p.id;
      const linksMeta = [p.liveUrl ? 'Live URL' : '', p.repoUrl ? 'GitHub' : ''].filter(Boolean).join(' + ');
      row.innerHTML = `
        <div class="item-row-left">
          ${p.image ? `<img src="${escapeHtml(p.image)}" alt="" class="item-thumb"/>` : ''}
          <div class="item-row-info">
            <div class="item-row-meta"><span class="drag-handle">DRAG</span>${escapeHtml(p.category)}${linksMeta ? ' | ' + escapeHtml(linksMeta) : ''}</div>
            <h4>${escapeHtml(p.title)}</h4>
            <p class="item-row-desc">${escapeHtml(p.description)}</p>
          </div>
        </div>
        <div class="item-row-actions">
          <button type="button" class="btn-sm" data-edit-proj="${p.id}">Edit</button>
          <button type="button" class="btn-sm btn-sm-danger" data-del-proj="${p.id}">Delete</button>
        </div>
      `;

      row.addEventListener('dragstart', (e) => {
        draggedProjectId = p.id;
        row.classList.add('is-dragging');
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      });

      row.addEventListener('dragend', () => {
        row.classList.remove('is-dragging');
        container.querySelectorAll('.item-row').forEach(el => el.classList.remove('is-drag-over'));
      });

      row.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (draggedProjectId && draggedProjectId !== p.id) {
          row.classList.add('is-drag-over');
        }
      });

      row.addEventListener('dragleave', () => {
        row.classList.remove('is-drag-over');
      });

      row.addEventListener('drop', async (e) => {
        e.preventDefault();
        row.classList.remove('is-drag-over');
        if (!draggedProjectId || draggedProjectId === p.id) return;
        const list = portfolioData.projects || [];
        const fromIdx = list.findIndex(x => x.id === draggedProjectId);
        const toIdx = list.findIndex(x => x.id === p.id);
        if (fromIdx === -1 || toIdx === -1) return;
        const [moved] = list.splice(fromIdx, 1);
        list.splice(toIdx, 0, moved);
        renderProjects();
        try {
          await api('/api/projects/reorder', {
            method: 'PUT',
            body: JSON.stringify({ ids: list.map(x => x.id) })
          });
          if (backendMode === 'server') showToast('Project order saved.');
        } catch (err) {
          showToast(err.message);
        }
      });

      container.appendChild(row);
    });

    container.querySelectorAll('[data-edit-proj]').forEach(btn => {
      btn.addEventListener('click', () => {
        const p = portfolioData.projects.find(x => x.id === btn.dataset.editProj);
        if (!p) return;
        document.getElementById('project-form-title').textContent = 'Edit Project';
        document.getElementById('proj-id').value = p.id;
        document.getElementById('proj-title').value = p.title;
        document.getElementById('proj-category').value = p.category;
        document.getElementById('proj-desc').value = p.description;
        document.getElementById('proj-focus-title').value = p.focusTitle || 'Focus Areas:';
        document.getElementById('proj-tags').value = (p.focusTags || []).join(', ');
        document.getElementById('proj-stack').value = p.techStack || '';
        document.getElementById('proj-repo').value = p.repoUrl || '';
        document.getElementById('proj-live').value = p.liveUrl || '';
        document.getElementById('proj-image').value = p.image || '';
        updatePreview(projPreview, p.image || '');
        document.getElementById('proj-cancel-btn').style.display = 'inline-flex';
      });
    });

    container.querySelectorAll('[data-del-proj]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this project?')) return;
        await api(`/api/projects/${btn.dataset.delProj}`, { method: 'DELETE' });
        if (backendMode === 'server') showToast('Project deleted.');
        await loadAllData();
      });
    });
  }

  function resetProjectForm() {
    document.getElementById('project-form').reset();
    document.getElementById('proj-id').value = '';
    document.getElementById('project-form-title').textContent = 'Add New Project';
    document.getElementById('proj-cancel-btn').style.display = 'none';
    updatePreview(projPreview, '');
  }

  document.getElementById('proj-cancel-btn').addEventListener('click', resetProjectForm);

  document.getElementById('project-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('proj-id').value;
    const payload = {
      title: document.getElementById('proj-title').value.trim(),
      category: document.getElementById('proj-category').value.trim(),
      description: document.getElementById('proj-desc').value.trim(),
      focusTitle: document.getElementById('proj-focus-title').value.trim() || 'Focus Areas:',
      focusTags: document.getElementById('proj-tags').value.split(',').map(s => s.trim()).filter(Boolean),
      techStack: document.getElementById('proj-stack').value.trim(),
      repoUrl: document.getElementById('proj-repo').value.trim(),
      liveUrl: document.getElementById('proj-live').value.trim(),
      image: document.getElementById('proj-image').value.trim() || 'images/project_gym.jpg'
    };
    if (id) {
      await api(`/api/projects/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      if (backendMode === 'server') showToast('Project updated.');
    } else {
      await api('/api/projects', { method: 'POST', body: JSON.stringify(payload) });
      if (backendMode === 'server') showToast('Project added.');
    }
    resetProjectForm();
    await loadAllData();
  });

  // ---- JOURNEY / ROLES ----
  function renderJourney() {
    const container = document.getElementById('journey-list');
    container.innerHTML = '';
    (portfolioData.journey || []).forEach(j => {
      const row = document.createElement('div');
      row.className = 'item-row';
      row.innerHTML = `
        <div class="item-row-info">
          <div class="item-row-meta">${escapeHtml(j.number)} | ${escapeHtml(j.company)} | ${escapeHtml(j.period)}</div>
          <h4>${escapeHtml(j.title)}</h4>
          <p class="item-row-desc">${escapeHtml(j.description)}</p>
        </div>
        <div class="item-row-actions">
          <button type="button" class="btn-sm" data-edit-jrn="${j.id}">Edit</button>
          <button type="button" class="btn-sm btn-sm-danger" data-del-jrn="${j.id}">Delete</button>
        </div>
      `;
      container.appendChild(row);
    });

    container.querySelectorAll('[data-edit-jrn]').forEach(btn => {
      btn.addEventListener('click', () => {
        const j = portfolioData.journey.find(x => x.id === btn.dataset.editJrn);
        if (!j) return;
        document.getElementById('journey-form-title').textContent = 'Edit Role / Journey';
        document.getElementById('jrn-id').value = j.id;
        document.getElementById('jrn-number').value = j.number;
        document.getElementById('jrn-company').value = j.company;
        document.getElementById('jrn-period').value = j.period;
        document.getElementById('jrn-title').value = j.title;
        document.getElementById('jrn-desc').value = j.description;
        document.getElementById('jrn-cancel-btn').style.display = 'inline-flex';
      });
    });

    container.querySelectorAll('[data-del-jrn]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this role?')) return;
        await api(`/api/journey/${btn.dataset.delJrn}`, { method: 'DELETE' });
        if (backendMode === 'server') showToast('Role deleted.');
        await loadAllData();
      });
    });
  }

  function resetJourneyForm() {
    document.getElementById('journey-form').reset();
    document.getElementById('jrn-id').value = '';
    document.getElementById('journey-form-title').textContent = 'Add Role / Journey Step';
    document.getElementById('jrn-cancel-btn').style.display = 'none';
  }

  document.getElementById('jrn-cancel-btn').addEventListener('click', resetJourneyForm);

  document.getElementById('journey-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('jrn-id').value;
    const payload = {
      number: document.getElementById('jrn-number').value.trim() || '01',
      company: document.getElementById('jrn-company').value.trim(),
      period: document.getElementById('jrn-period').value.trim(),
      title: document.getElementById('jrn-title').value.trim(),
      description: document.getElementById('jrn-desc').value.trim()
    };
    if (id) {
      await api(`/api/journey/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      if (backendMode === 'server') showToast('Role updated.');
    } else {
      await api('/api/journey', { method: 'POST', body: JSON.stringify(payload) });
      if (backendMode === 'server') showToast('Role added.');
    }
    resetJourneyForm();
    await loadAllData();
  });

  // ---- ACHIEVEMENTS ----
  function renderAchievements() {
    const container = document.getElementById('achievements-list');
    container.innerHTML = '';
    (portfolioData.achievements || []).forEach(a => {
      const row = document.createElement('div');
      row.className = 'item-row';
      row.innerHTML = `
        <div class="item-row-info">
          <div class="item-row-meta">${escapeHtml(a.issuer)} | ${escapeHtml(a.year)}</div>
          <h4>${escapeHtml(a.title)}</h4>
          <p class="item-row-desc">${escapeHtml(a.description)}</p>
        </div>
        <div class="item-row-actions">
          <button type="button" class="btn-sm" data-edit-ach="${a.id}">Edit</button>
          <button type="button" class="btn-sm btn-sm-danger" data-del-ach="${a.id}">Delete</button>
        </div>
      `;
      container.appendChild(row);
    });

    container.querySelectorAll('[data-edit-ach]').forEach(btn => {
      btn.addEventListener('click', () => {
        const a = portfolioData.achievements.find(x => x.id === btn.dataset.editAch);
        if (!a) return;
        document.getElementById('ach-form-title').textContent = 'Edit Achievement';
        document.getElementById('ach-id').value = a.id;
        document.getElementById('ach-title').value = a.title;
        document.getElementById('ach-issuer').value = a.issuer;
        document.getElementById('ach-year').value = a.year;
        document.getElementById('ach-desc').value = a.description;
        document.getElementById('ach-cancel-btn').style.display = 'inline-flex';
      });
    });

    container.querySelectorAll('[data-del-ach]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this achievement?')) return;
        await api(`/api/achievements/${btn.dataset.delAch}`, { method: 'DELETE' });
        if (backendMode === 'server') showToast('Achievement deleted.');
        await loadAllData();
      });
    });
  }

  function resetAchForm() {
    document.getElementById('ach-form').reset();
    document.getElementById('ach-id').value = '';
    document.getElementById('ach-form-title').textContent = 'Add Achievement';
    document.getElementById('ach-cancel-btn').style.display = 'none';
  }

  document.getElementById('ach-cancel-btn').addEventListener('click', resetAchForm);

  document.getElementById('ach-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('ach-id').value;
    const payload = {
      title: document.getElementById('ach-title').value.trim(),
      issuer: document.getElementById('ach-issuer').value.trim(),
      year: document.getElementById('ach-year').value.trim(),
      description: document.getElementById('ach-desc').value.trim()
    };
    if (id) {
      await api(`/api/achievements/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      if (backendMode === 'server') showToast('Achievement updated.');
    } else {
      await api('/api/achievements', { method: 'POST', body: JSON.stringify(payload) });
      if (backendMode === 'server') showToast('Achievement added.');
    }
    resetAchForm();
    await loadAllData();
  });

  // ---- PROFILE ----
  function fillProfileForm() {
    const p = portfolioData.profile || {};
    document.getElementById('prof-greeting').value = p.greeting || '';
    document.getElementById('prof-disciplines').value = (p.disciplines || []).join(', ');
    document.getElementById('prof-role1').value = p.roleLine1 || '';
    document.getElementById('prof-role2').value = p.roleLine2 || '';
    document.getElementById('prof-city').value = p.locationCity || '';
    document.getElementById('prof-country').value = p.locationCountry || '';
    if (document.getElementById('prof-skills')) {
      document.getElementById('prof-skills').value = (p.skills || []).join(', ');
    }
    document.getElementById('prof-hero-image').value = p.heroImage || '';
    document.getElementById('prof-about-headline').value = p.aboutHeadline || '';
    document.getElementById('prof-about-sub').value = p.aboutSubheadline || '';
    document.getElementById('prof-about-bio').value = p.aboutBio || '';
    document.getElementById('prof-education').value = p.education || '';
    document.getElementById('prof-college').value = p.college || '';
    document.getElementById('prof-period').value = p.degreePeriod || '';
    document.getElementById('prof-grad').value = p.graduationYear || '';
  }

  document.getElementById('profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      greeting: document.getElementById('prof-greeting').value.trim(),
      disciplines: document.getElementById('prof-disciplines').value.split(',').map(s => s.trim()).filter(Boolean),
      roleLine1: document.getElementById('prof-role1').value.trim(),
      roleLine2: document.getElementById('prof-role2').value.trim(),
      locationCity: document.getElementById('prof-city').value.trim(),
      locationCountry: document.getElementById('prof-country').value.trim(),
      heroImage: document.getElementById('prof-hero-image').value.trim(),
      aboutHeadline: document.getElementById('prof-about-headline').value.trim(),
      aboutSubheadline: document.getElementById('prof-about-sub').value.trim(),
      aboutBio: document.getElementById('prof-about-bio').value.trim(),
      education: document.getElementById('prof-education').value.trim(),
      college: document.getElementById('prof-college').value.trim(),
      degreePeriod: document.getElementById('prof-period').value.trim(),
      graduationYear: document.getElementById('prof-grad').value.trim()
    };
    if (document.getElementById('prof-skills')) {
      payload.skills = document.getElementById('prof-skills').value.split(',').map(s => s.trim()).filter(Boolean);
    }
    await api('/api/portfolio/profile', { method: 'PUT', body: JSON.stringify(payload) });
    if (backendMode === 'server') showToast('Profile details saved.');
    await loadAllData();
  });

  // ---- TECHNICAL INTERESTS ----
  function renderInterests() {
    const container = document.getElementById('interests-list');
    container.innerHTML = '';
    (portfolioData.interests || []).forEach(item => {
      const row = document.createElement('div');
      row.className = 'item-row';
      row.innerHTML = `
        <div class="item-row-info">
          <h4>${escapeHtml(item.title)}</h4>
          <p class="item-row-desc">${escapeHtml(item.description)}</p>
        </div>
        <div class="item-row-actions">
          <button type="button" class="btn-sm" data-edit-int="${item.id}">Edit</button>
          <button type="button" class="btn-sm btn-sm-danger" data-del-int="${item.id}">Delete</button>
        </div>
      `;
      container.appendChild(row);
    });

    container.querySelectorAll('[data-edit-int]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = portfolioData.interests.find(x => x.id === btn.dataset.editInt);
        if (!i) return;
        document.getElementById('int-form-title').textContent = 'Edit Technical Interest';
        document.getElementById('int-id').value = i.id;
        document.getElementById('int-title').value = i.title;
        document.getElementById('int-desc').value = i.description;
        document.getElementById('int-cancel-btn').style.display = 'inline-flex';
      });
    });

    container.querySelectorAll('[data-del-int]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this technical interest?')) return;
        await api(`/api/interests/${btn.dataset.delInt}`, { method: 'DELETE' });
        if (backendMode === 'server') showToast('Interest deleted.');
        await loadAllData();
      });
    });
  }

  function resetIntForm() {
    document.getElementById('int-form').reset();
    document.getElementById('int-id').value = '';
    document.getElementById('int-form-title').textContent = 'Add Technical Interest';
    document.getElementById('int-cancel-btn').style.display = 'none';
  }

  document.getElementById('int-cancel-btn').addEventListener('click', resetIntForm);

  document.getElementById('int-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('int-id').value;
    const payload = {
      title: document.getElementById('int-title').value.trim(),
      description: document.getElementById('int-desc').value.trim()
    };
    if (id) {
      await api(`/api/interests/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      if (backendMode === 'server') showToast('Interest updated.');
    } else {
      await api('/api/interests', { method: 'POST', body: JSON.stringify(payload) });
      if (backendMode === 'server') showToast('Interest added.');
    }
    resetIntForm();
    await loadAllData();
  });

  // ---- MESSAGES ----
  async function loadMessages() {
    const container = document.getElementById('messages-list');
    try {
      const msgs = await api('/api/messages');
      if (!msgs.length) {
        container.innerHTML = '<p class="item-row-desc">No messages received yet.</p>';
        return;
      }
      container.innerHTML = '';
      msgs.forEach(m => {
        const row = document.createElement('div');
        row.className = 'item-row';
        row.innerHTML = `
          <div class="item-row-info">
            <div class="item-row-meta">${escapeHtml(m.name)} (${escapeHtml(m.email)})</div>
            <h4>${escapeHtml(m.subject)}</h4>
            <p class="item-row-desc">${escapeHtml(m.message)}</p>
          </div>
          <div class="item-row-actions">
            <button type="button" class="btn-sm btn-sm-danger" data-del-msg="${m.id}">Delete</button>
          </div>
        `;
        container.appendChild(row);
      });
      container.querySelectorAll('[data-del-msg]').forEach(btn => {
        btn.addEventListener('click', async () => {
          await api(`/api/messages/${btn.dataset.delMsg}`, { method: 'DELETE' });
          showToast('Message deleted.');
          loadMessages();
        });
      });
    } catch {
      container.innerHTML = '';
    }
  }

  // ---- SECURITY SETTINGS ----
  document.getElementById('security-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      authMode: document.getElementById('sec-mode').value,
      email: document.getElementById('sec-email').value.trim(),
      phone: document.getElementById('sec-phone').value.trim(),
      smsWebhookUrl: document.getElementById('sec-webhook').value.trim()
    };
    const newPass = document.getElementById('sec-password').value;
    if (newPass) payload.newPassword = newPass;

    if (document.getElementById('sec-gh-token')) {
      saveGitHubSyncConfig({
        token: document.getElementById('sec-gh-token').value.trim(),
        repo: document.getElementById('sec-gh-repo').value.trim() || 'anunayera-developer/Portfolio',
        branch: document.getElementById('sec-gh-branch').value.trim() || 'main'
      });
    }

    try {
      await api('/api/auth/settings', { method: 'POST', body: JSON.stringify(payload) });
      document.getElementById('sec-password').value = '';
      showToast('Login & security settings updated.');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Export JSON
  document.getElementById('export-json-btn').addEventListener('click', () => {
    if (!portfolioData) return;
    const blob = new Blob([JSON.stringify(portfolioData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'portfolio.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  init();
})();
