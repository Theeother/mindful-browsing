// popup/popup.js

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

const MODE_DESC = {
  work:  '🎯 Strict limits — stay focused.',
  chill: '🌊 Relaxed limits — you deserve a break.'
};

let currentData = null;

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

document.addEventListener('DOMContentLoaded', () => {
  loadData();
  setupModeToggle();
  document.getElementById('open-options-btn')?.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  // Today's date in footer
  const d = new Date();
  document.getElementById('footer-date').textContent =
    d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
});

async function loadData() {
  try {
    const data = await sendMessage({ type: 'GET_POPUP_DATA' });
    currentData = data;
    renderMode(data.mode);
    renderSites(data.sites, data.mode);
  } catch (err) {
    document.getElementById('sites-list').innerHTML =
      '<div class="loading-placeholder">Error loading data</div>';
  }
}

// ---------------------------------------------------------------------------
// Mode
// ---------------------------------------------------------------------------

function setupModeToggle() {
  document.getElementById('mode-toggle')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('.mode-btn');
    if (!btn) return;
    const mode = btn.dataset.mode;
    if (mode === currentData?.mode) return;

    await sendMessage({ type: 'SET_MODE', mode });
    showToast(`Switched to ${mode === 'work' ? 'Work' : 'Chill'} mode`);
    loadData();
  });
}

function renderMode(mode) {
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });
  document.getElementById('mode-desc').textContent = MODE_DESC[mode] || '';
}

// ---------------------------------------------------------------------------
// Sites
// ---------------------------------------------------------------------------

function renderSites(sites, mode) {
  const container = document.getElementById('sites-list');
  if (!sites || Object.keys(sites).length === 0) {
    container.innerHTML = '<div class="loading-placeholder">No sites configured</div>';
    return;
  }

  container.innerHTML = '';
  for (const [siteKey, site] of Object.entries(sites)) {
    container.appendChild(buildSiteCard(siteKey, site));
  }
}

function buildSiteCard(siteKey, site) {
  const card = document.createElement('div');
  card.className = 'site-card' + (site.enabled ? '' : ' disabled');

  const sessionPct = Math.min(100, Math.round((site.sessionsToday / site.maxSessionsPerDay) * 100));
  const sessionWarn = sessionPct >= 80;

  const maxTimeSecs = site.maxSessionDurationSeconds * site.maxSessionsPerDay;
  const timePct = Math.min(100, Math.round((site.totalTimeSeconds / maxTimeSecs) * 100));
  const timeWarn = timePct >= 80;

  const totalMins = Math.round(site.totalTimeSeconds / 60);
  const maxMins = Math.round(maxTimeSecs / 60);

  const dotClass = !site.enabled
    ? 'inactive'
    : site.sessionsToday >= site.maxSessionsPerDay
    ? 'limited'
    : '';

  card.innerHTML = `
    <div class="site-card-header">
      <div class="site-name">
        <span class="site-status-dot ${dotClass}"></span>
        ${SITE_ICONS[siteKey] || '🌐'} ${site.name}
      </div>
    </div>
    <div class="stat-row">
      <div class="stat-label">Sessions</div>
      <div class="stat-bar-wrap">
        <div class="stat-bar${sessionWarn ? ' warn' : ''}" style="width:${sessionPct}%"></div>
      </div>
      <div class="stat-value">${site.sessionsToday}/${site.maxSessionsPerDay}</div>
    </div>
    <div class="stat-row">
      <div class="stat-label">Time</div>
      <div class="stat-bar-wrap">
        <div class="stat-bar${timeWarn ? ' warn' : ''}" style="width:${timePct}%"></div>
      </div>
      <div class="stat-value">${totalMins}/${maxMins}m</div>
    </div>
    ${site.emergencyUsesLeft > 0 ? `
      <button class="emergency-btn" data-site="${siteKey}">
        ⚡ Emergency access (${site.emergencyUsesLeft} left)
      </button>` : `
      <button class="emergency-btn" disabled>
        ⚡ No emergency uses left
      </button>`}
  `;

  card.querySelector('.emergency-btn:not([disabled])')?.addEventListener('click', async () => {
    // Get the active tab and send emergency request
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;
    const result = await sendMessage({ type: 'EMERGENCY_ACCESS', siteKey });
    if (result?.granted) {
      showToast(`⚡ ${site.name} unlocked for ${Math.round(result.durationSeconds / 60)} min`);
      // Tell the content script to refresh
      try {
        await chrome.tabs.sendMessage(tab.id, { type: 'CONFIG_UPDATED' });
      } catch {
        // Tab may not have content script
      }
      setTimeout(loadData, 500);
    } else {
      showToast('Emergency access not available', true);
    }
  });

  return card;
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function sendMessage(msg) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

function showToast(text, isError = false) {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = 'toast' + (isError ? ' error' : '');
  toast.textContent = text;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 2600);
}
