// content/contentScript.js — Self-contained content script (no ES module imports)
// Handles: URL monitoring, intent gate, element blocking, session timer, heartbeat

(function () {
  'use strict';

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------

  let state = {
    currentUrl: '',
    status: null,       // last GET_STATUS response
    sessionId: null,
    timeLeft: 0,
    maxDuration: 0,
    heartbeatTimer: null,
    countdownTimer: null,
    domObserver: null,
    urlObserver: null,
    overlayEl: null,
    timerEl: null,
    intentSelected: null,
    delayTimer: null
  };

  const HEARTBEAT_INTERVAL_MS = 15000;
  const SITE_ICONS = {
    'instagram.com': '📸',
    'youtube.com': '▶️',
    'reddit.com': '🤖',
    'twitter.com': '🐦',
    'x.com': '🐦',
    'tiktok.com': '🎵',
    'facebook.com': '👤',
    'linkedin.com': '💼'
  };

  // -------------------------------------------------------------------------
  // Boot
  // -------------------------------------------------------------------------

  init();

  function init() {
    // Intercept SPA navigation
    interceptHistoryAPI();
    setupURLObserver();
    evaluatePage();
  }

  // -------------------------------------------------------------------------
  // URL change detection (SPAs use pushState/replaceState)
  // -------------------------------------------------------------------------

  function interceptHistoryAPI() {
    const wrap = (original) =>
      function (...args) {
        const result = original.apply(this, args);
        window.dispatchEvent(new Event('mb-urlchange'));
        return result;
      };

    history.pushState = wrap(history.pushState);
    history.replaceState = wrap(history.replaceState);
    window.addEventListener('popstate', () =>
      window.dispatchEvent(new Event('mb-urlchange'))
    );
  }

  function setupURLObserver() {
    window.addEventListener('mb-urlchange', () => {
      setTimeout(evaluatePage, 200); // small delay for SPA to settle
    });
  }

  // -------------------------------------------------------------------------
  // Core evaluation — called on every URL change
  // -------------------------------------------------------------------------

  function evaluatePage() {
    const url = window.location.href;
    if (url === state.currentUrl) return;
    state.currentUrl = url;

    // Stop any existing session tracking
    stopSession();
    removeOverlay();
    removeTimer();

    chrome.runtime.sendMessage({ type: 'GET_STATUS', url }, (response) => {
      if (chrome.runtime.lastError) {
        console.warn('[MB] GET_STATUS error:', chrome.runtime.lastError.message);
        return;
      }
      if (!response) return;
      state.status = response;
      handleStatus(response);
    });
  }

  function handleStatus(status) {
    switch (status.action) {
      case 'unmanaged':
        // No rules for this site/path — do nothing
        break;

      case 'allow':
        // Active session — resume timer and block elements
        state.sessionId = status.sessionId;
        state.timeLeft = status.timeLeft;
        state.maxDuration = status.maxDuration;
        startHeartbeat();
        showTimer();
        applyElementBlocking(status.elementBlocking, status.siteKey);
        break;

      case 'intent_gate':
        showIntentGate(status);
        break;

      case 'block':
        showBlockedOverlay(status);
        break;

      case 'cooldown':
        showCooldownOverlay(status);
        break;

      case 'limit_reached':
        showLimitReachedOverlay(status);
        break;

      case 'session_expired':
        showSessionExpiredOverlay(status);
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Overlays
  // -------------------------------------------------------------------------

  function createOverlay(className) {
    removeOverlay();
    const el = document.createElement('div');
    el.id = 'mb-overlay';
    el.className = className;
    document.documentElement.appendChild(el);
    state.overlayEl = el;
    return el;
  }

  function removeOverlay() {
    if (state.overlayEl) {
      state.overlayEl.remove();
      state.overlayEl = null;
    }
    if (state.delayTimer) {
      clearInterval(state.delayTimer);
      state.delayTimer = null;
    }
    state.intentSelected = null;
  }

  // --- Intent Gate ---

  function showIntentGate(status) {
    const overlay = createOverlay('mb-dimmed');
    const icon = SITE_ICONS[status.siteKey] || '🌐';
    const friction = status.friction || {};
    const stats = status.stats || {};
    const sessionsToday = stats.sessionsToday || 0;
    const totalTimeMins = Math.round((stats.totalTimeSeconds || 0) / 60);

    let statsHtml = '';
    if (friction.showStats) {
      statsHtml = `
        <div class="mb-stat-line">
          📊 ${sessionsToday} session${sessionsToday !== 1 ? 's' : ''} today
          · ${totalTimeMins} min spent on ${status.siteName}
          &nbsp;·&nbsp; ${status.sessionsToday}/${status.maxSessionsPerDay} used
        </div>`;
    }

    const intentOptions = getIntentOptions(status.siteKey);

    overlay.innerHTML = `
      <div class="mb-card">
        <span class="mb-site-icon">${icon}</span>
        <h2>Opening ${status.siteName}</h2>
        <p>What's your intention right now?</p>
        ${statsHtml}
        <div class="mb-intent-options" id="mb-intent-options">
          ${intentOptions.map((opt) => `
            <button class="mb-intent-btn" data-intent="${opt.value}">
              ${opt.emoji} ${opt.label}
            </button>`).join('')}
        </div>
        ${friction.requirePhrase ? `
          <input class="mb-phrase-input" id="mb-phrase-input"
            placeholder='Type: "${friction.confirmPhrase}"' autocomplete="off" />` : ''}
        <div class="mb-delay-bar" id="mb-delay-bar" style="display:none">
          <div class="mb-delay-bar-fill" id="mb-delay-fill" style="width:0%"></div>
        </div>
        <div class="mb-delay-text" id="mb-delay-text"></div>
        <button class="mb-btn-primary" id="mb-confirm-btn" disabled>
          Continue →
        </button>
        <button class="mb-btn-secondary" id="mb-cancel-btn">
          Go back
        </button>
        ${status.emergencyUsesLeft > 0 ? `
          <button class="mb-btn-emergency" id="mb-emergency-btn">
            ⚡ Emergency access (${status.emergencyUsesLeft} left today)
          </button>` : ''}
      </div>`;

    // Intent button selection
    overlay.querySelectorAll('.mb-intent-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        overlay.querySelectorAll('.mb-intent-btn').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        state.intentSelected = btn.dataset.intent;
        onIntentSelected(overlay, status, friction);
      });
    });

    overlay.querySelector('#mb-cancel-btn')?.addEventListener('click', () => {
      navigateAway(status);
    });

    overlay.querySelector('#mb-emergency-btn')?.addEventListener('click', () => {
      handleEmergencyAccess(status.siteKey);
    });

    const confirmBtn = overlay.querySelector('#mb-confirm-btn');
    confirmBtn?.addEventListener('click', () => {
      if (state.intentSelected) {
        startApprovedSession(status, state.intentSelected);
      }
    });
  }

  function onIntentSelected(overlay, status, friction) {
    const confirmBtn = overlay.querySelector('#mb-confirm-btn');
    const delayBar = overlay.querySelector('#mb-delay-bar');
    const delayFill = overlay.querySelector('#mb-delay-fill');
    const delayText = overlay.querySelector('#mb-delay-text');
    const phraseInput = overlay.querySelector('#mb-phrase-input');

    const delaySeconds = friction.delaySeconds || 0;

    if (friction.requirePhrase && phraseInput) {
      confirmBtn.disabled = true;
      phraseInput.addEventListener('input', () => {
        const ok = phraseInput.value.trim() === (friction.confirmPhrase || '');
        confirmBtn.disabled = !ok || (delaySeconds > 0 && state._delayDone !== true);
      });
    }

    if (delaySeconds > 0) {
      delayBar.style.display = 'block';
      delayText.textContent = `Please wait ${delaySeconds}s…`;
      confirmBtn.disabled = true;

      let remaining = delaySeconds;
      delayFill.style.width = '0%';

      if (state.delayTimer) clearInterval(state.delayTimer);
      state.delayTimer = setInterval(() => {
        remaining--;
        const pct = Math.round(((delaySeconds - remaining) / delaySeconds) * 100);
        delayFill.style.width = pct + '%';
        delayText.textContent = remaining > 0 ? `Please wait ${remaining}s…` : 'Ready!';

        if (remaining <= 0) {
          clearInterval(state.delayTimer);
          state._delayDone = true;
          delayText.textContent = 'Ready!';

          if (friction.requirePhrase && phraseInput) {
            const ok = phraseInput.value.trim() === (friction.confirmPhrase || '');
            confirmBtn.disabled = !ok;
          } else {
            confirmBtn.disabled = false;
          }
        }
      }, 1000);
    } else {
      state._delayDone = true;
      if (!friction.requirePhrase) {
        confirmBtn.disabled = false;
      }
    }
  }

  function startApprovedSession(status, intentResponse) {
    removeOverlay();
    chrome.runtime.sendMessage(
      { type: 'SESSION_START', siteKey: status.siteKey, intentResponse },
      (result) => {
        if (chrome.runtime.lastError || !result) return;
        state.sessionId = result.sessionId;
        state.timeLeft = result.maxDurationSeconds;
        state.maxDuration = result.maxDurationSeconds;
        startHeartbeat();
        showTimer();
        applyElementBlocking(status.elementBlocking, status.siteKey);
      }
    );
  }

  // --- Blocked overlay ---

  function showBlockedOverlay(status) {
    const overlay = createOverlay('mb-blocked');
    const icon = SITE_ICONS[status.siteKey] || '🌐';
    const stats = status.stats || {};

    overlay.innerHTML = `
      <div class="mb-card">
        <span class="mb-site-icon">${icon}</span>
        <h2>This area is blocked</h2>
        <p>
          <strong>${status.siteName}</strong> has a rule blocking this section.<br>
          Only specific paths are allowed for intentional access.
        </p>
        <div class="mb-info-box">
          📊 Sessions today: <strong>${stats.sessionsToday || 0} / ${stats.maxSessionsPerDay || '?'}</strong><br>
          ⏱️ Time spent: <strong>${Math.round((stats.totalTimeSeconds || 0) / 60)} min</strong>
        </div>
        <button class="mb-btn-primary" id="mb-redirect-btn">
          Go to allowed area →
        </button>
        <button class="mb-btn-secondary" id="mb-back-btn">Go back</button>
      </div>`;

    overlay.querySelector('#mb-redirect-btn')?.addEventListener('click', () => {
      if (status.redirectTo) {
        window.location.href = status.redirectTo;
      }
    });

    overlay.querySelector('#mb-back-btn')?.addEventListener('click', () => {
      history.back();
    });
  }

  // --- Cooldown overlay ---

  function showCooldownOverlay(status) {
    const overlay = createOverlay('mb-blocked');
    const icon = SITE_ICONS[status.siteKey] || '🌐';

    const formatTime = (s) => {
      const m = Math.floor(s / 60), sec = s % 60;
      return m > 0 ? `${m}m ${sec}s` : `${sec}s`;
    };

    let remaining = status.cooldownRemainingSeconds || 0;

    overlay.innerHTML = `
      <div class="mb-card">
        <span class="mb-site-icon">${icon}</span>
        <h2>Cooldown active</h2>
        <p>You need to wait between sessions. This helps you stay intentional.</p>
        <div class="mb-info-box">
          ⏳ Cooldown remaining: <strong id="mb-cooldown-time">${formatTime(remaining)}</strong><br>
          📊 Sessions today: <strong>${status.sessionsToday} / ${status.maxSessionsPerDay}</strong>
        </div>
        <button class="mb-btn-secondary" id="mb-back-btn">Go back</button>
      </div>`;

    overlay.querySelector('#mb-back-btn')?.addEventListener('click', () => {
      history.back();
    });

    // Live cooldown countdown
    const tick = setInterval(() => {
      remaining--;
      const el = overlay.querySelector('#mb-cooldown-time');
      if (el) el.textContent = formatTime(Math.max(0, remaining));
      if (remaining <= 0) {
        clearInterval(tick);
        evaluatePage();
      }
    }, 1000);
  }

  // --- Limit reached overlay ---

  function showLimitReachedOverlay(status) {
    const overlay = createOverlay('mb-blocked');
    const icon = SITE_ICONS[status.siteKey] || '🌐';
    const stats = status.stats || {};

    overlay.innerHTML = `
      <div class="mb-card">
        <span class="mb-site-icon">${icon}</span>
        <h2>Daily limit reached</h2>
        <p>
          You've used all <strong>${status.maxSessionsPerDay}</strong> sessions
          for <strong>${status.siteName}</strong> today. Come back tomorrow!
        </p>
        <div class="mb-info-box">
          ⏱️ Total time today: <strong>${Math.round((stats.totalTimeSeconds || 0) / 60)} min</strong><br>
          🔄 Sessions used: <strong>${status.sessionsToday} / ${status.maxSessionsPerDay}</strong>
        </div>
        ${status.emergencyUsesLeft > 0 ? `
          <button class="mb-btn-emergency" id="mb-emergency-btn">
            ⚡ Emergency access (${status.emergencyUsesLeft} left)
          </button>` : ''}
        <button class="mb-btn-secondary" id="mb-back-btn">Go back</button>
      </div>`;

    overlay.querySelector('#mb-back-btn')?.addEventListener('click', () => history.back());
    overlay.querySelector('#mb-emergency-btn')?.addEventListener('click', () => {
      handleEmergencyAccess(status.siteKey);
    });
  }

  // --- Session expired overlay ---

  function showSessionExpiredOverlay(status) {
    const overlay = createOverlay('mb-blocked');
    const icon = SITE_ICONS[status.siteKey] || '🌐';

    overlay.innerHTML = `
      <div class="mb-card">
        <span class="mb-site-icon">${icon}</span>
        <h2>Session time's up</h2>
        <p>Your allocated time for this session has ended.</p>
        <div class="mb-info-box">
          You can start a new session after the cooldown, or use emergency access.
        </div>
        <button class="mb-btn-secondary" id="mb-back-btn">Leave site</button>
      </div>`;

    overlay.querySelector('#mb-back-btn')?.addEventListener('click', () => {
      window.location.href = 'about:blank';
    });
  }

  // -------------------------------------------------------------------------
  // Session timer widget
  // -------------------------------------------------------------------------

  function showTimer() {
    removeTimer();

    const el = document.createElement('div');
    el.id = 'mb-timer';
    el.innerHTML = `<span class="mb-timer-dot"></span><span id="mb-timer-text">${formatTime(state.timeLeft)}</span>`;
    document.documentElement.appendChild(el);
    state.timerEl = el;

    state.countdownTimer = setInterval(() => {
      state.timeLeft--;
      const textEl = el.querySelector('#mb-timer-text');
      if (textEl) textEl.textContent = formatTime(Math.max(0, state.timeLeft));

      // Color state
      el.className = state.timeLeft <= 60 ? 'danger' : state.timeLeft <= 120 ? 'warning' : '';

      if (state.timeLeft <= 0) {
        stopSession();
        removeTimer();
        removeOverlay();
        showSessionExpiredOverlay(state.status || {});
      }
    }, 1000);
  }

  function removeTimer() {
    if (state.timerEl) {
      state.timerEl.remove();
      state.timerEl = null;
    }
    if (state.countdownTimer) {
      clearInterval(state.countdownTimer);
      state.countdownTimer = null;
    }
  }

  function formatTime(seconds) {
    const s = Math.max(0, seconds);
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${String(sec).padStart(2, '0')}`;
  }

  // -------------------------------------------------------------------------
  // Heartbeat
  // -------------------------------------------------------------------------

  function startHeartbeat() {
    stopHeartbeat();
    state.heartbeatTimer = setInterval(() => {
      if (!state.sessionId) return;
      chrome.runtime.sendMessage(
        { type: 'SESSION_HEARTBEAT', sessionId: state.sessionId },
        (result) => {
          if (chrome.runtime.lastError) return;
          if (!result?.valid) {
            stopSession();
            removeTimer();
            showSessionExpiredOverlay(state.status || {});
          } else {
            state.timeLeft = result.timeLeft;
          }
        }
      );
    }, HEARTBEAT_INTERVAL_MS);
  }

  function stopHeartbeat() {
    if (state.heartbeatTimer) {
      clearInterval(state.heartbeatTimer);
      state.heartbeatTimer = null;
    }
  }

  function stopSession() {
    stopHeartbeat();
    if (state.sessionId) {
      chrome.runtime.sendMessage({ type: 'SESSION_END', sessionId: state.sessionId });
      state.sessionId = null;
    }
  }

  // -------------------------------------------------------------------------
  // Emergency access
  // -------------------------------------------------------------------------

  function handleEmergencyAccess(siteKey) {
    removeOverlay();
    chrome.runtime.sendMessage({ type: 'EMERGENCY_ACCESS', siteKey }, (result) => {
      if (chrome.runtime.lastError || !result?.granted) {
        alert('Emergency access not available.');
        return;
      }
      state.sessionId = result.sessionId;
      state.timeLeft = result.durationSeconds;
      state.maxDuration = result.durationSeconds;
      startHeartbeat();
      showTimer();
      if (state.status?.elementBlocking) {
        applyElementBlocking(state.status.elementBlocking, siteKey);
      }
    });
  }

  // -------------------------------------------------------------------------
  // Element blocking (DOM mutation observer)
  // -------------------------------------------------------------------------

  function applyElementBlocking(rules, siteKey) {
    if (!rules || !siteKey) return;

    // Stop previous observer
    if (state.domObserver) {
      state.domObserver.disconnect();
      state.domObserver = null;
    }

    const apply = () => blockElements(rules, siteKey);
    apply();

    // Re-apply as SPA loads new content
    state.domObserver = new MutationObserver(apply);
    state.domObserver.observe(document.documentElement, {
      childList: true,
      subtree: true
    });
  }

  function blockElements(rules, siteKey) {
    if (!rules) return;

    if (siteKey === 'instagram.com') blockInstagram(rules);
    else if (siteKey === 'youtube.com') blockYouTube(rules);
    else if (siteKey === 'reddit.com') blockReddit(rules);
    else if (siteKey === 'twitter.com' || siteKey === 'x.com') blockTwitter(rules);
  }

  function hide(selector) {
    document.querySelectorAll(selector).forEach((el) => {
      if (!el.dataset.mbHidden) {
        el.style.setProperty('display', 'none', 'important');
        el.dataset.mbHidden = '1';
      }
    });
  }

  function blockInstagram(rules) {
    if (rules.feed) {
      // Main home feed
      hide('article[role="presentation"]');
      hide('[data-testid="user-avatar"]'); // feed avatars
      hide('section main > div > div > div > div > div:first-child'); // feed wrapper
      injectCSS('mb-ig-feed', `
        main[role="main"] section > main > div > div > div > div > div:first-child article { display:none!important; }
        div[data-pagelet="FeedUnit"] { display:none!important; }
      `);
    }
    if (rules.reels) {
      hide('a[href="/reels/"]');
      injectCSS('mb-ig-reels', `
        a[href*="/reels"] { display:none!important; }
        div[role="dialog"] video ~ div { display:none!important; }
      `);
    }
    if (rules.explore) {
      hide('a[href="/explore/"]');
      injectCSS('mb-ig-explore', `
        a[href="/explore/"] { display:none!important; }
        main section > div > div > div._aabd { display:none!important; }
      `);
    }
    if (rules.suggestedPosts) {
      injectCSS('mb-ig-suggested', `
        article > div > div > div > div > div > span:has(+ div > a[href*="?igsh"]) { display:none!important; }
      `);
    }
  }

  function blockYouTube(rules) {
    if (rules.homepage) {
      // Homepage grid of videos shown on ytd-browse
      injectCSS('mb-yt-home', `
        ytd-rich-grid-renderer { display:none!important; }
        ytd-browse[page-subtype="home"] ytd-rich-grid-renderer { display:none!important; }
        #contents.ytd-rich-grid-renderer { display:none!important; }
      `);
    }
    if (rules.recommendations) {
      injectCSS('mb-yt-rec', `
        ytd-watch-next-secondary-results-renderer { display:none!important; }
        #secondary #related { display:none!important; }
        ytd-compact-video-renderer { display:none!important; }
      `);
    }
    if (rules.sidebar) {
      injectCSS('mb-yt-sidebar', `
        ytd-guide-renderer { display:none!important; }
        #guide { display:none!important; }
        tp-yt-app-drawer { display:none!important; }
        ytd-mini-guide-renderer { display:none!important; }
      `);
    }
    if (rules.endScreen) {
      injectCSS('mb-yt-endscreen', `
        .ytp-ce-element { display:none!important; }
        .videowall-endscreen { display:none!important; }
        .ytp-endscreen-content { display:none!important; }
      `);
    }
    if (rules.shorts) {
      injectCSS('mb-yt-shorts', `
        ytd-reel-shelf-renderer { display:none!important; }
        a[href^="/shorts"] { display:none!important; }
        ytd-guide-entry-renderer a[href="/shorts"] { display:none!important; }
      `);
    }
  }

  function blockReddit(rules) {
    if (rules.feed) {
      injectCSS('mb-rd-feed', `
        .Post { display:none!important; }
        shreddit-post { display:none!important; }
        [data-testid="post-container"] { display:none!important; }
        faceplate-tracker[source="home"] { display:none!important; }
      `);
    }
    if (rules.sidebar) {
      injectCSS('mb-rd-sidebar', `
        aside { display:none!important; }
        [class*="sidebar"] { display:none!important; }
      `);
    }
    if (rules.promoted) {
      injectCSS('mb-rd-promoted', `
        [data-adclicklocation] { display:none!important; }
        shreddit-ad-post { display:none!important; }
      `);
    }
  }

  function blockTwitter(rules) {
    if (rules.feed) {
      injectCSS('mb-tw-feed', `
        [data-testid="primaryColumn"] [data-testid="cellInnerDiv"] { display:none!important; }
        [aria-label="Timeline: Your Home Timeline"] > div > div { display:none!important; }
      `);
    }
    if (rules.trending) {
      injectCSS('mb-tw-trend', `
        [aria-label="Timeline: Trending now"] { display:none!important; }
        [data-testid="trend"] { display:none!important; }
      `);
    }
    if (rules.suggestions) {
      injectCSS('mb-tw-suggest', `
        [aria-label="Who to follow"] { display:none!important; }
        [data-testid="UserCell"] { display:none!important; }
      `);
    }
  }

  // -------------------------------------------------------------------------
  // CSS injection helper (idempotent)
  // -------------------------------------------------------------------------

  function injectCSS(id, css) {
    if (document.getElementById('mb-css-' + id)) return;
    const style = document.createElement('style');
    style.id = 'mb-css-' + id;
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }

  // -------------------------------------------------------------------------
  // Navigation helpers
  // -------------------------------------------------------------------------

  function navigateAway(status) {
    if (document.referrer && !document.referrer.includes(window.location.hostname)) {
      history.back();
    } else {
      window.location.href = 'about:blank';
    }
  }

  // -------------------------------------------------------------------------
  // Intent options per site
  // -------------------------------------------------------------------------

  function getIntentOptions(siteKey) {
    const options = {
      'instagram.com': [
        { value: 'messaging', emoji: '💬', label: 'Check messages / DMs' },
        { value: 'posting',   emoji: '📤', label: 'Post something' },
        { value: 'research',  emoji: '🔍', label: 'Research / work-related' },
        { value: 'casual',    emoji: '🌀', label: 'Casual / scrolling' }
      ],
      'youtube.com': [
        { value: 'learning',      emoji: '📚', label: 'Learning / tutorial' },
        { value: 'entertainment', emoji: '🎬', label: 'Specific video I want to watch' },
        { value: 'music',         emoji: '🎵', label: 'Background music / focus' },
        { value: 'casual',        emoji: '🌀', label: 'Just browsing' }
      ],
      'reddit.com': [
        { value: 'research',  emoji: '🔍', label: 'Looking something up' },
        { value: 'community', emoji: '👥', label: 'Specific community I follow' },
        { value: 'casual',    emoji: '🌀', label: 'Casual browsing' }
      ]
    };

    return options[siteKey] || [
      { value: 'purposeful', emoji: '🎯', label: 'Purposeful — I know why I'm here' },
      { value: 'casual',     emoji: '🌀', label: 'Casual / checking in' }
    ];
  }

  // -------------------------------------------------------------------------
  // Background message listener (for server-push events)
  // -------------------------------------------------------------------------

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === 'SESSION_EXPIRED') {
      stopSession();
      removeTimer();
      showSessionExpiredOverlay(state.status || {});
    }
    if (message.type === 'CONFIG_UPDATED') {
      evaluatePage();
    }
  });

})();
