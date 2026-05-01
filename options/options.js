// options/options.js

const SITE_ICONS = {
  'instagram.com': '📸',
  'youtube.com':   '▶️',
  'reddit.com':    '🤖',
  'twitter.com':   '🐦',
  'x.com':         '🐦',
  'tiktok.com':    '🎵',
  'facebook.com':  '👤',
  'linkedin.com':  '💼'
};

// Instagram element options
const ELEMENT_OPTIONS = {
  'instagram.com': [
    { key: 'feed',           label: 'Home feed',         desc: 'Main scrolling feed of posts' },
    { key: 'reels',          label: 'Reels',             desc: 'Short video reels tab' },
    { key: 'explore',        label: 'Explore page',      desc: 'Discovery / explore tab' },
    { key: 'suggestedPosts', label: 'Suggested posts',   desc: 'Algorithm-recommended posts' },
    { key: 'stories',        label: 'Stories',           desc: 'Stories bar at top of feed' }
  ],
  'youtube.com': [
    { key: 'homepage',       label: 'Homepage grid',     desc: 'Video grid on home tab' },
    { key: 'recommendations',label: 'Recommendations',   desc: 'Sidebar "up next" videos' },
    { key: 'sidebar',        label: 'Navigation sidebar',desc: 'Left sidebar with links' },
    { key: 'endScreen',      label: 'End screen',        desc: 'Videos shown when video ends' },
    { key: 'comments',       label: 'Comments',          desc: 'Comment section under videos' },
    { key: 'shorts',         label: 'Shorts',            desc: 'YouTube Shorts shelf and tab' }
  ],
  'reddit.com': [
    { key: 'feed',     label: 'Post feed',    desc: 'Main feed of posts' },
    { key: 'sidebar',  label: 'Sidebar',      desc: 'Right sidebar widgets' },
    { key: 'promoted', label: 'Promoted posts', desc: 'Ads and sponsored content' }
  ],
  'twitter.com': [
    { key: 'feed',        label: 'Timeline',         desc: 'Home timeline tweets' },
    { key: 'trending',    label: 'Trending topics',  desc: 'What\'s trending widget' },
    { key: 'suggestions', label: 'Who to follow',    desc: 'Account suggestions' }
  ]
};

// ---- State ----

let config = null;
let editingSiteKey = null; // null = adding new site
let hasUnsavedChanges = false;
let unlocked = false; // tracks password gate

// ---- Init ----

document.addEventListener('DOMContentLoaded', async () => {
  await checkPasswordGate();
  await loadConfig();
  setupNavigation();
  setupAntiCheat();
  setupDataSection();
  setupSiteModal();
});

async function checkPasswordGate() {
  const result = await sendMessage({ type: 'VERIFY_PASSWORD', password: '' });
  if (result?.valid) {
    unlocked = true;
    return;
  }

  // Show password gate
  document.getElementById('password-gate').style.display = 'block';
  document.querySelectorAll('.content-section').forEach(s => s.style.display = 'none');
  document.getElementById('save-bar').style.display = 'none';

  document.getElementById('gate-unlock-btn').addEventListener('click', async () => {
    const pw = document.getElementById('gate-password-input').value;
    const res = await sendMessage({ type: 'VERIFY_PASSWORD', password: pw });
    if (res?.valid) {
      unlocked = true;
      document.getElementById('password-gate').style.display = 'none';
      document.querySelectorAll('.content-section').forEach(s => s.style.display = '');
      document.getElementById('save-bar').style.display = '';
      activateSection('sites');
    } else {
      document.getElementById('gate-error').textContent = 'Incorrect password.';
    }
  });

  document.getElementById('gate-password-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('gate-unlock-btn').click();
  });
}

async function loadConfig() {
  config = await sendMessage({ type: 'GET_CONFIG' });
  renderSitesList();
  renderModesSection();
  applyAntiCheatSettings();
}

// ---- Navigation ----

function setupNavigation() {
  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', () => activateSection(item.dataset.section));
  });
}

function activateSection(name) {
  document.querySelectorAll('.nav-item').forEach(i => i.classList.toggle('active', i.dataset.section === name));
  document.querySelectorAll('.content-section').forEach(s => s.classList.toggle('active', s.id === `section-${name}`));
}

// ---- Sites list ----

function renderSitesList() {
  const list = document.getElementById('sites-list');
  list.innerHTML = '';

  for (const [siteKey, siteConfig] of Object.entries(config.sites || {})) {
    const card = document.createElement('div');
    card.className = 'site-list-card';
    const ruleCount = (siteConfig.pathRules || []).length;
    card.innerHTML = `
      <div class="site-list-card-left">
        <span class="site-list-icon">${SITE_ICONS[siteKey] || '🌐'}</span>
        <div>
          <div class="site-list-name">${siteConfig.name || siteKey}</div>
          <div class="site-list-domain">${siteKey}</div>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:10px">
        <span class="site-list-badge ${siteConfig.enabled ? '' : 'disabled'}">
          ${siteConfig.enabled ? `${ruleCount} rules` : 'Disabled'}
        </span>
        <span style="color:#475569;font-size:14px">›</span>
      </div>
    `;
    card.addEventListener('click', () => openSiteModal(siteKey));
    list.appendChild(card);
  }

  document.getElementById('add-site-btn').onclick = () => openSiteModal(null);
}

// ---- Modes section ----

function renderModesSection() {
  const container = document.getElementById('modes-content');
  container.innerHTML = '';

  for (const [siteKey, siteConfig] of Object.entries(config.sites || {})) {
    const work = siteConfig.workMode || {};
    const chill = siteConfig.chillMode || {};

    const card = document.createElement('div');
    card.className = 'mode-site-card';
    card.innerHTML = `
      <h3>${SITE_ICONS[siteKey] || '🌐'} ${siteConfig.name || siteKey}</h3>
      <div class="mode-grid">
        <div>
          <div class="mode-col-label">🎯 Work mode</div>
          <div class="field">
            <label>Max sessions/day</label>
            <input type="number" class="text-input narrow" data-site="${siteKey}" data-mode="work" data-field="maxSessionsPerDay"
              value="${work.maxSessionsPerDay || siteConfig.sessionConfig?.maxSessionsPerDay || 3}" min="1" max="50" />
          </div>
          <div class="field">
            <label>Max duration (sec)</label>
            <input type="number" class="text-input narrow" data-site="${siteKey}" data-mode="work" data-field="maxSessionDurationSeconds"
              value="${work.maxSessionDurationSeconds || siteConfig.sessionConfig?.maxSessionDurationSeconds || 180}" min="30" />
          </div>
          <div class="field">
            <label>Cooldown (sec)</label>
            <input type="number" class="text-input narrow" data-site="${siteKey}" data-mode="work" data-field="cooldownBetweenSessionsSeconds"
              value="${work.cooldownBetweenSessionsSeconds || siteConfig.sessionConfig?.cooldownBetweenSessionsSeconds || 3600}" min="0" />
          </div>
        </div>
        <div>
          <div class="mode-col-label">🌊 Chill mode</div>
          <div class="field">
            <label>Max sessions/day</label>
            <input type="number" class="text-input narrow" data-site="${siteKey}" data-mode="chill" data-field="maxSessionsPerDay"
              value="${chill.maxSessionsPerDay || siteConfig.sessionConfig?.maxSessionsPerDay || 10}" min="1" max="50" />
          </div>
          <div class="field">
            <label>Max duration (sec)</label>
            <input type="number" class="text-input narrow" data-site="${siteKey}" data-mode="chill" data-field="maxSessionDurationSeconds"
              value="${chill.maxSessionDurationSeconds || siteConfig.sessionConfig?.maxSessionDurationSeconds || 600}" min="30" />
          </div>
          <div class="field">
            <label>Cooldown (sec)</label>
            <input type="number" class="text-input narrow" data-site="${siteKey}" data-mode="chill" data-field="cooldownBetweenSessionsSeconds"
              value="${chill.cooldownBetweenSessionsSeconds || siteConfig.sessionConfig?.cooldownBetweenSessionsSeconds || 600}" min="0" />
          </div>
        </div>
      </div>
    `;

    card.querySelectorAll('input[data-mode]').forEach(input => {
      input.addEventListener('change', () => {
        const sk = input.dataset.site;
        const mode = input.dataset.mode;
        const field = input.dataset.field;
        const val = parseInt(input.value, 10);
        if (!config.sites[sk]) return;
        if (mode === 'work') {
          config.sites[sk].workMode = config.sites[sk].workMode || {};
          config.sites[sk].workMode[field] = val;
        } else {
          config.sites[sk].chillMode = config.sites[sk].chillMode || {};
          config.sites[sk].chillMode[field] = val;
        }
        markDirty();
      });
    });

    container.appendChild(card);
  }
}

// ---- Site modal ----

function setupSiteModal() {
  document.getElementById('modal-cancel-btn').addEventListener('click', closeSiteModal);
  document.getElementById('modal-save-btn').addEventListener('click', saveSiteFromModal);
  document.getElementById('delete-site-btn').addEventListener('click', deleteSiteFromModal);
  document.getElementById('add-rule-btn').addEventListener('click', addPathRule);

  // Tab switching
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  // Session duration label updates
  ['work-max-duration', 'chill-max-duration', 'emergency-duration'].forEach(id => {
    const input = document.getElementById(id);
    const labelId = id.replace('max-duration', 'duration-label').replace('emergency-duration', 'emergency-duration-label');
    input?.addEventListener('input', () => {
      const label = document.getElementById(labelId);
      if (label) label.textContent = formatSeconds(parseInt(input.value, 10));
    });
  });

  ['work-cooldown', 'chill-cooldown'].forEach(id => {
    const input = document.getElementById(id);
    const labelId = id + '-label';
    input?.addEventListener('input', () => {
      const label = document.getElementById(labelId);
      if (label) label.textContent = formatSeconds(parseInt(input.value, 10));
    });
  });

  // Close modal on overlay click
  document.getElementById('site-modal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('site-modal')) closeSiteModal();
  });

  // Save bar
  document.getElementById('save-btn').addEventListener('click', saveAllConfig);
}

function openSiteModal(siteKey) {
  editingSiteKey = siteKey;
  const modal = document.getElementById('site-modal');
  const isNew = siteKey === null;

  document.getElementById('modal-title').textContent = isNew ? 'Add new site' : `Configure ${config.sites[siteKey]?.name || siteKey}`;
  document.getElementById('delete-site-btn').style.display = isNew ? 'none' : '';

  // Reset tabs
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
  document.querySelector('.tab-btn[data-tab="basic"]').classList.add('active');
  document.getElementById('tab-basic').classList.add('active');

  const site = siteKey ? (config.sites[siteKey] || {}) : {};
  const sc = site.sessionConfig || {};
  const fr = site.friction || {};
  const wm = site.workMode || {};
  const cm = site.chillMode || {};

  // Basic
  document.getElementById('site-domain').value = isNew ? '' : siteKey;
  document.getElementById('site-domain').disabled = !isNew;
  document.getElementById('site-name').value = site.name || '';
  document.getElementById('site-redirect').value = site.redirectTo || '/';
  document.getElementById('site-enabled').checked = site.enabled !== false;

  // Path rules
  renderPathRules(site.pathRules || []);

  // Element blocking
  renderElementBlocking(siteKey, site.elementBlocking || {});

  // Session
  document.getElementById('work-max-sessions').value = wm.maxSessionsPerDay || sc.maxSessionsPerDay || 3;
  document.getElementById('work-max-duration').value = wm.maxSessionDurationSeconds || sc.maxSessionDurationSeconds || 180;
  document.getElementById('work-cooldown').value = wm.cooldownBetweenSessionsSeconds || sc.cooldownBetweenSessionsSeconds || 3600;
  document.getElementById('chill-max-sessions').value = cm.maxSessionsPerDay || sc.maxSessionsPerDay || 10;
  document.getElementById('chill-max-duration').value = cm.maxSessionDurationSeconds || sc.maxSessionDurationSeconds || 600;
  document.getElementById('chill-cooldown').value = cm.cooldownBetweenSessionsSeconds || sc.cooldownBetweenSessionsSeconds || 600;
  document.getElementById('emergency-uses').value = sc.emergencyAccessPerDay || 2;
  document.getElementById('emergency-duration').value = sc.emergencyAccessDurationSeconds || 600;

  // Update labels
  ['work-max-duration', 'chill-max-duration', 'emergency-duration'].forEach(id => {
    const input = document.getElementById(id);
    const labelId = id.replace('max-duration', 'duration-label').replace('emergency-duration', 'emergency-duration-label');
    const label = document.getElementById(labelId);
    if (label) label.textContent = formatSeconds(parseInt(input.value, 10));
  });
  ['work-cooldown', 'chill-cooldown'].forEach(id => {
    const input = document.getElementById(id);
    const label = document.getElementById(id + '-label');
    if (label) label.textContent = formatSeconds(parseInt(input.value, 10));
  });

  // Friction
  document.getElementById('friction-enabled').checked = fr.enabled !== false;
  document.getElementById('friction-intent-gate').checked = fr.intentGate !== false;
  document.getElementById('friction-delay').value = fr.delaySeconds || 5;
  document.getElementById('friction-require-phrase').checked = fr.requirePhrase || false;
  document.getElementById('friction-phrase').value = fr.confirmPhrase || 'I am being intentional';
  document.getElementById('friction-show-stats').checked = fr.showStats !== false;

  modal.style.display = 'flex';
}

function closeSiteModal() {
  document.getElementById('site-modal').style.display = 'none';
  editingSiteKey = null;
}

function saveSiteFromModal() {
  const isNew = editingSiteKey === null;
  const domainInput = document.getElementById('site-domain').value.trim().toLowerCase();

  if (isNew && !domainInput) {
    alert('Please enter a domain.');
    return;
  }

  const siteKey = isNew ? domainInput : editingSiteKey;

  const pathRules = collectPathRules();
  const elementBlocking = collectElementBlocking();

  const workMaxDur = parseInt(document.getElementById('work-max-duration').value, 10);
  const chillMaxDur = parseInt(document.getElementById('chill-max-duration').value, 10);

  const updatedSite = {
    ...(config.sites[siteKey] || {}),
    name: document.getElementById('site-name').value.trim() || siteKey,
    enabled: document.getElementById('site-enabled').checked,
    redirectTo: document.getElementById('site-redirect').value.trim() || '/',
    pathRules,
    elementBlocking,
    sessionConfig: {
      ...(config.sites[siteKey]?.sessionConfig || {}),
      maxSessionsPerDay: parseInt(document.getElementById('work-max-sessions').value, 10),
      maxSessionDurationSeconds: workMaxDur,
      cooldownBetweenSessionsSeconds: parseInt(document.getElementById('work-cooldown').value, 10),
      emergencyAccessPerDay: parseInt(document.getElementById('emergency-uses').value, 10),
      emergencyAccessDurationSeconds: parseInt(document.getElementById('emergency-duration').value, 10)
    },
    workMode: {
      maxSessionsPerDay: parseInt(document.getElementById('work-max-sessions').value, 10),
      maxSessionDurationSeconds: workMaxDur,
      cooldownBetweenSessionsSeconds: parseInt(document.getElementById('work-cooldown').value, 10)
    },
    chillMode: {
      maxSessionsPerDay: parseInt(document.getElementById('chill-max-sessions').value, 10),
      maxSessionDurationSeconds: chillMaxDur,
      cooldownBetweenSessionsSeconds: parseInt(document.getElementById('chill-cooldown').value, 10)
    },
    friction: {
      enabled: document.getElementById('friction-enabled').checked,
      intentGate: document.getElementById('friction-intent-gate').checked,
      delaySeconds: parseInt(document.getElementById('friction-delay').value, 10) || 0,
      requirePhrase: document.getElementById('friction-require-phrase').checked,
      confirmPhrase: document.getElementById('friction-phrase').value.trim(),
      showStats: document.getElementById('friction-show-stats').checked
    }
  };

  config.sites[siteKey] = updatedSite;
  closeSiteModal();
  renderSitesList();
  renderModesSection();
  markDirty();
}

function deleteSiteFromModal() {
  if (!editingSiteKey) return;
  if (!confirm(`Delete rules for ${editingSiteKey}? This cannot be undone.`)) return;
  delete config.sites[editingSiteKey];
  closeSiteModal();
  renderSitesList();
  renderModesSection();
  markDirty();
}

// ---- Path rules ----

function renderPathRules(rules) {
  const list = document.getElementById('path-rules-list');
  list.innerHTML = '';
  rules.forEach((rule, i) => {
    list.appendChild(buildPathRuleRow(rule, i));
  });
}

function buildPathRuleRow(rule, index) {
  const row = document.createElement('div');
  row.className = 'path-rule-row';
  row.dataset.index = index;
  row.innerHTML = `
    <span class="drag-handle">⠿</span>
    <input type="text" class="text-input path-rule-pattern" value="${escapeHtml(rule.pattern || '')}" placeholder="/path/to/allow*" />
    <select class="path-rule-action">
      <option value="allow" ${rule.action === 'allow' ? 'selected' : ''}>allow</option>
      <option value="block" ${rule.action === 'block' ? 'selected' : ''}>block</option>
    </select>
    <button class="delete-rule-btn" title="Remove">✕</button>
  `;
  row.querySelector('.delete-rule-btn').addEventListener('click', () => row.remove());
  return row;
}

function addPathRule() {
  const list = document.getElementById('path-rules-list');
  const index = list.children.length;
  list.appendChild(buildPathRuleRow({ pattern: '/*', action: 'block' }, index));
}

function collectPathRules() {
  const rows = document.querySelectorAll('.path-rule-row');
  return Array.from(rows).map(row => ({
    id: 'rule-' + Date.now() + '-' + Math.random().toString(36).slice(2),
    pattern: row.querySelector('.path-rule-pattern').value.trim(),
    action: row.querySelector('.path-rule-action').value
  })).filter(r => r.pattern);
}

// ---- Element blocking ----

function renderElementBlocking(siteKey, currentBlocking) {
  const list = document.getElementById('element-blocking-list');
  list.innerHTML = '';

  const options = ELEMENT_OPTIONS[siteKey] || [];

  if (options.length === 0) {
    list.innerHTML = '<p class="field-hint">No pre-configured element options for this site. You can add custom CSS rules after saving.</p>';
    return;
  }

  options.forEach(opt => {
    const row = document.createElement('div');
    row.className = 'element-toggle-row';
    row.innerHTML = `
      <div>
        <div class="element-toggle-label">${opt.label}</div>
        <div class="element-toggle-desc">${opt.desc}</div>
      </div>
      <label class="toggle">
        <input type="checkbox" data-key="${opt.key}" ${currentBlocking[opt.key] ? 'checked' : ''} />
        <span class="toggle-slider"></span>
      </label>
    `;
    list.appendChild(row);
  });
}

function collectElementBlocking() {
  const result = {};
  document.querySelectorAll('#element-blocking-list input[data-key]').forEach(input => {
    result[input.dataset.key] = input.checked;
  });
  return result;
}

// ---- Anti-cheat settings ----

function applyAntiCheatSettings() {
  const select = document.getElementById('cooldown-select');
  if (select) {
    const val = config.settingsChangeCooldownSeconds || 300;
    select.value = String(val);
  }

  const hasPassword = !!config.settingsPassword;
  document.getElementById('set-password-btn').style.display = hasPassword ? 'none' : '';
  document.getElementById('remove-password-btn').style.display = hasPassword ? '' : 'none';
}

function setupAntiCheat() {
  document.getElementById('cooldown-select')?.addEventListener('change', (e) => {
    config.settingsChangeCooldownSeconds = parseInt(e.target.value, 10);
    markDirty();
  });

  document.getElementById('set-password-btn')?.addEventListener('click', () => {
    document.getElementById('password-modal').style.display = 'flex';
  });

  document.getElementById('cancel-password-btn')?.addEventListener('click', () => {
    document.getElementById('password-modal').style.display = 'none';
  });

  document.getElementById('confirm-password-btn')?.addEventListener('click', async () => {
    const pw1 = document.getElementById('new-password-input').value;
    const pw2 = document.getElementById('confirm-password-input').value;
    const err = document.getElementById('password-error');

    if (!pw1) { err.textContent = 'Password cannot be empty.'; return; }
    if (pw1 !== pw2) { err.textContent = 'Passwords do not match.'; return; }

    await sendMessage({ type: 'SET_PASSWORD', password: pw1 });
    document.getElementById('password-modal').style.display = 'none';
    err.textContent = '';
    config.settingsPassword = btoa(pw1); // local mirror
    applyAntiCheatSettings();
    showSaveStatus('Password saved.');
  });

  document.getElementById('remove-password-btn')?.addEventListener('click', async () => {
    if (!confirm('Remove settings password?')) return;
    await sendMessage({ type: 'SET_PASSWORD', password: '' });
    config.settingsPassword = null;
    applyAntiCheatSettings();
    showSaveStatus('Password removed.');
  });
}

// ---- Data section ----

function setupDataSection() {
  document.getElementById('export-config-btn')?.addEventListener('click', exportConfig);
  document.getElementById('import-config-btn')?.addEventListener('click', () => {
    document.getElementById('import-file').click();
  });
  document.getElementById('import-file')?.addEventListener('change', importConfig);
  document.getElementById('export-stats-btn')?.addEventListener('click', exportStats);
  document.getElementById('reset-all-btn')?.addEventListener('click', resetAll);
}

async function exportConfig() {
  const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
  downloadBlob(blob, 'mindful-browsing-config.json');
}

async function importConfig(e) {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const imported = JSON.parse(text);
    if (!imported.sites) throw new Error('Invalid config file');
    config = imported;
    await sendMessage({ type: 'SAVE_CONFIG', config, bypassCooldown: true });
    renderSitesList();
    renderModesSection();
    applyAntiCheatSettings();
    showSaveStatus('Configuration imported successfully.');
  } catch (err) {
    alert('Import failed: ' + err.message);
  }
  e.target.value = '';
}

async function exportStats() {
  const result = await chrome.storage.local.get('stats');
  const blob = new Blob([JSON.stringify(result.stats || {}, null, 2)], { type: 'application/json' });
  downloadBlob(blob, 'mindful-browsing-stats.json');
}

async function resetAll() {
  if (!confirm('This will erase ALL settings and statistics. Are you sure?')) return;
  if (!confirm('This is irreversible. Continue?')) return;
  await chrome.storage.local.clear();
  location.reload();
}

// ---- Save ----

function markDirty() {
  hasUnsavedChanges = true;
  showSaveStatus('Unsaved changes');
}

async function saveAllConfig() {
  const result = await sendMessage({ type: 'SAVE_CONFIG', config });

  if (result?.applied === false) {
    const mins = Math.ceil(result.cooldownSeconds / 60);
    showSaveStatus(`Settings queued — will apply in ${mins} min (anti-cheat cooldown)`);
  } else {
    showSaveStatus('Settings saved ✓');
    hasUnsavedChanges = false;
  }
}

function showSaveStatus(msg) {
  const el = document.getElementById('save-status');
  if (el) {
    el.textContent = msg;
    setTimeout(() => { if (el.textContent === msg) el.textContent = ''; }, 4000);
  }
}

// ---- Utilities ----

function sendMessage(msg) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (response) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(response);
    });
  });
}

function formatSeconds(s) {
  if (!s || s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

function escapeHtml(str) {
  return str.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Warn on unsaved changes
window.addEventListener('beforeunload', (e) => {
  if (hasUnsavedChanges) {
    e.preventDefault();
    e.returnValue = '';
  }
});
