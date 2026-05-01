// src/background.js — Main service worker / event orchestrator

import {
  getConfig,
  setConfig,
  processPendingChanges,
  getTodayStats,
  getActiveSessions,
  saveActiveSessions,
  addPendingChange
} from './storage.js';
import { evaluateURL, getEffectiveSessionConfig } from './rulesEngine.js';
import {
  getSessionStatus,
  startSession,
  heartbeat,
  endSession,
  requestEmergencyAccess,
  getAllTodayStats,
  periodicCleanup
} from './sessionTracker.js';

// ---------------------------------------------------------------------------
// Alarm registration
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(async () => {
  chrome.alarms.create('periodic-cleanup', { periodInMinutes: 1 });
  chrome.alarms.create('apply-pending-settings', { periodInMinutes: 1 });

  // Ensure default config is stored on first install
  const config = await getConfig();
  await setConfig(config);

  console.log('[MindfulBrowsing] Installed and initialised.');
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'periodic-cleanup') {
    await periodicCleanup();
    await updateAllBadges();
  }
  if (alarm.name === 'apply-pending-settings') {
    await applyPendingSettings();
  }
});

// ---------------------------------------------------------------------------
// Tab tracking — end sessions when tabs close or navigate away
// ---------------------------------------------------------------------------

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await endSessionsForTab(tabId);
});

chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
  if (details.frameId !== 0) return; // top-frame only

  const { tabId, url } = details;
  const config = await getConfig();
  const evaluation = evaluateURL(url, config.sites);

  // If navigating to a site we manage, end any existing session for that tab
  // so the content script can properly re-evaluate intent gate etc.
  if (evaluation) {
    await endSessionsForTab(tabId, evaluation.siteKey);
  }
});

// ---------------------------------------------------------------------------
// Message handler — single entry point for all messages
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse).catch((err) => {
    console.error('[MindfulBrowsing] Message error:', err);
    sendResponse({ error: err.message });
  });
  return true; // keep the message channel open for async response
});

async function handleMessage(message, sender) {
  const tabId = sender?.tab?.id;

  switch (message.type) {
    case 'GET_STATUS':
      return await handleGetStatus(message.url, tabId);

    case 'SESSION_START':
      return await handleSessionStart(message.siteKey, tabId, message.intentResponse);

    case 'SESSION_HEARTBEAT':
      return await handleHeartbeat(message.sessionId, tabId);

    case 'SESSION_END':
      await endSession(message.sessionId, tabId);
      return { ok: true };

    case 'EMERGENCY_ACCESS':
      return await handleEmergencyAccess(message.siteKey, tabId);

    case 'GET_POPUP_DATA':
      return await handleGetPopupData();

    case 'SET_MODE':
      return await handleSetMode(message.mode);

    case 'GET_CONFIG':
      return await getConfig();

    case 'SAVE_CONFIG':
      return await handleSaveConfig(message.config, message.bypassCooldown);

    case 'VERIFY_PASSWORD':
      return await handleVerifyPassword(message.password);

    case 'SET_PASSWORD':
      return await handleSetPassword(message.password);

    default:
      return { error: 'Unknown message type: ' + message.type };
  }
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

async function handleGetStatus(url, tabId) {
  const config = await getConfig();
  const evaluation = evaluateURL(url, config.sites);

  if (!evaluation) return { action: 'unmanaged' };

  const { siteKey, siteConfig, pathAction } = evaluation;
  const sessionConfig = getEffectiveSessionConfig(siteConfig, config.mode);
  const todayStats = await getTodayStats(siteKey);

  // If the path itself is blocked, check if there's an active session for the tab
  // (user may have navigated from an allowed path)
  if (pathAction === 'block') {
    // Still need to check if they're in an active session — if yes, end it first
    // then show blocked state
    return {
      action: 'block',
      siteKey,
      siteName: siteConfig.name,
      redirectTo: siteConfig.redirectTo,
      stats: formatStats(todayStats, sessionConfig)
    };
  }

  // Path is allowed — now check session status
  const sessionStatus = await getSessionStatus(siteKey, tabId);

  if (sessionStatus.hasActiveSession) {
    return {
      action: 'allow',
      siteKey,
      siteName: siteConfig.name,
      sessionId: sessionStatus.sessionId,
      timeLeft: sessionStatus.timeLeft,
      maxDuration: sessionStatus.maxDuration,
      elementBlocking: siteConfig.elementBlocking,
      stats: formatStats(todayStats, sessionConfig)
    };
  }

  if (!sessionStatus.allowed) {
    if (sessionStatus.reason === 'session_expired') {
      return {
        action: 'session_expired',
        siteKey,
        siteName: siteConfig.name,
        redirectTo: siteConfig.redirectTo,
        stats: formatStats(todayStats, sessionConfig)
      };
    }

    if (sessionStatus.reason === 'limit_reached') {
      return {
        action: 'limit_reached',
        siteKey,
        siteName: siteConfig.name,
        sessionsToday: sessionStatus.sessionsToday,
        maxSessionsPerDay: sessionStatus.maxSessionsPerDay,
        emergencyUsesLeft: sessionStatus.emergencyUsesLeft,
        stats: formatStats(todayStats, sessionConfig)
      };
    }

    if (sessionStatus.reason === 'cooldown') {
      return {
        action: 'cooldown',
        siteKey,
        siteName: siteConfig.name,
        cooldownRemainingSeconds: sessionStatus.cooldownRemainingSeconds,
        sessionsToday: sessionStatus.sessionsToday,
        maxSessionsPerDay: sessionStatus.maxSessionsPerDay,
        stats: formatStats(todayStats, sessionConfig)
      };
    }

    // intent_gate_required — path is allowed but session must be started
    return {
      action: 'intent_gate',
      siteKey,
      siteName: siteConfig.name,
      friction: siteConfig.friction,
      sessionConfig,
      sessionsToday: sessionStatus.sessionsToday,
      maxSessionsPerDay: sessionStatus.maxSessionsPerDay,
      emergencyUsesLeft: sessionStatus.emergencyUsesLeft,
      stats: formatStats(todayStats, sessionConfig),
      mode: config.mode
    };
  }

  return { action: 'unmanaged' };
}

async function handleSessionStart(siteKey, tabId, intentResponse) {
  const result = await startSession(siteKey, tabId, intentResponse);
  await updateBadge(tabId, siteKey);
  return result;
}

async function handleHeartbeat(sessionId, tabId) {
  const result = await heartbeat(sessionId, tabId);
  if (!result.valid && result.reason === 'expired') {
    // Notify the tab that the session expired
    try {
      await chrome.tabs.sendMessage(tabId, { type: 'SESSION_EXPIRED' });
    } catch {
      // Tab may have closed
    }
  }
  return result;
}

async function handleEmergencyAccess(siteKey, tabId) {
  const result = await requestEmergencyAccess(siteKey, tabId);
  if (result.granted) {
    await updateBadge(tabId, siteKey);
  }
  return result;
}

async function handleGetPopupData() {
  const config = await getConfig();
  const allStats = await getAllTodayStats(config.sites);

  const siteSummaries = {};
  for (const [siteKey, siteConfig] of Object.entries(config.sites)) {
    const stats = allStats[siteKey] || {};
    const sessionConfig = getEffectiveSessionConfig(siteConfig, config.mode);
    siteSummaries[siteKey] = {
      name: siteConfig.name,
      enabled: siteConfig.enabled,
      sessionsToday: stats.sessionCount || 0,
      maxSessionsPerDay: sessionConfig.maxSessionsPerDay,
      totalTimeSeconds: stats.totalTimeSeconds || 0,
      maxSessionDurationSeconds: sessionConfig.maxSessionDurationSeconds,
      emergencyUsesLeft: Math.max(
        0,
        (sessionConfig.emergencyAccessPerDay || 2) - (stats.emergencyUsesUsed || 0)
      )
    };
  }

  return {
    mode: config.mode,
    sites: siteSummaries
  };
}

async function handleSetMode(mode) {
  const config = await getConfig();
  config.mode = mode;
  await setConfig(config);
  return { ok: true, mode };
}

async function handleSaveConfig(newConfig, bypassCooldown) {
  const config = await getConfig();
  const cooldownMs = (config.settingsChangeCooldownSeconds || 300) * 1000;

  if (bypassCooldown || cooldownMs === 0) {
    await setConfig(newConfig);
    return { ok: true, applied: true };
  }

  // Queue the change to apply after cooldown
  const applyAt = Date.now() + cooldownMs;
  await addPendingChange(newConfig, applyAt);

  return {
    ok: true,
    applied: false,
    applyAt,
    cooldownSeconds: Math.ceil(cooldownMs / 1000)
  };
}

async function handleVerifyPassword(password) {
  const config = await getConfig();
  if (!config.settingsPassword) return { valid: true }; // no password set
  return { valid: config.settingsPassword === btoa(password) };
}

async function handleSetPassword(password) {
  const config = await getConfig();
  config.settingsPassword = password ? btoa(password) : null;
  await setConfig(config);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Badge management
// ---------------------------------------------------------------------------

async function updateBadge(tabId, siteKey) {
  try {
    const stats = await getTodayStats(siteKey);
    const count = stats.sessionCount || 0;
    await chrome.action.setBadgeText({ text: String(count), tabId });
    await chrome.action.setBadgeBackgroundColor({ color: '#6366f1', tabId });
  } catch {
    // Tab may not be accessible
  }
}

async function updateAllBadges() {
  try {
    const tabs = await chrome.tabs.query({});
    const config = await getConfig();
    for (const tab of tabs) {
      if (!tab.url || !tab.id) continue;
      const ev = evaluateURL(tab.url, config.sites);
      if (ev) await updateBadge(tab.id, ev.siteKey);
    }
  } catch (err) {
    console.error('[MindfulBrowsing] Badge update error:', err);
  }
}

// ---------------------------------------------------------------------------
// Settings cooldown processor
// ---------------------------------------------------------------------------

async function applyPendingSettings() {
  const ready = await processPendingChanges();
  for (const item of ready) {
    await setConfig(item.change);
    console.log('[MindfulBrowsing] Applied pending settings change', item.id);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function endSessionsForTab(tabId, siteKey) {
  const sessions = await getActiveSessions();
  let changed = false;

  for (const [id, session] of Object.entries(sessions)) {
    if (session.tabId !== tabId) continue;
    if (siteKey && session.siteKey !== siteKey) continue;
    await endSession(id, tabId);
    delete sessions[id];
    changed = true;
  }

  if (changed) await saveActiveSessions(sessions);
}

function formatStats(todayStats, sessionConfig) {
  return {
    sessionsToday: todayStats.sessionCount || 0,
    totalTimeSeconds: todayStats.totalTimeSeconds || 0,
    maxSessionsPerDay: sessionConfig.maxSessionsPerDay,
    lastSessionEnd: todayStats.lastSessionEndTime || null
  };
}
