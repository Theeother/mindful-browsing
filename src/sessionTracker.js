// src/sessionTracker.js — Session lifecycle management

import {
  getActiveSessions,
  saveActiveSessions,
  getTodayStats,
  saveTodayStats,
  getConfig,
  getSiteConfig
} from './storage.js';
import { getEffectiveSessionConfig } from './rulesEngine.js';

// Sessions are considered stale if no heartbeat in 3 minutes
const STALE_SESSION_THRESHOLD_MS = 3 * 60 * 1000;

function makeSessionId(siteKey, tabId) {
  return `${siteKey}::${tabId}::${Date.now()}`;
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

// --- Session State Check ---

/**
 * Returns the current session status for a site+tab combination.
 * Cleans up stale sessions in the process.
 */
export async function getSessionStatus(siteKey, tabId) {
  const [sessions, todayStats, config] = await Promise.all([
    getActiveSessions(),
    getTodayStats(siteKey),
    getConfig()
  ]);

  const siteConfig = config.sites[siteKey];
  if (!siteConfig) return { allowed: false, reason: 'unconfigured' };

  const sessionConfig = getEffectiveSessionConfig(siteConfig, config.mode);

  // Clean stale sessions (no heartbeat)
  const now = Date.now();
  let changed = false;
  for (const [id, session] of Object.entries(sessions)) {
    if (now - session.lastHeartbeat > STALE_SESSION_THRESHOLD_MS) {
      await finalizeSession(id, session, sessions, todayStats, siteKey);
      delete sessions[id];
      changed = true;
    }
  }
  if (changed) await saveActiveSessions(sessions);

  // Check for an existing active session for this site+tab
  const activeForTab = Object.entries(sessions).find(
    ([, s]) => s.siteKey === siteKey && s.tabId === tabId
  );

  if (activeForTab) {
    const [sessionId, session] = activeForTab;
    const elapsed = Math.floor((now - session.startTime) / 1000);
    const maxDuration = session.maxDurationSeconds;
    const timeLeft = Math.max(0, maxDuration - elapsed);

    if (timeLeft <= 0) {
      // Session expired
      await endSession(sessionId, tabId);
      return { allowed: false, reason: 'session_expired' };
    }

    return {
      allowed: true,
      hasActiveSession: true,
      sessionId,
      timeLeft,
      maxDuration
    };
  }

  // No active session for this tab — check if we can start one

  // Count sessions for this site across all tabs today
  const activeSiteSessionCount = Object.values(sessions).filter(
    s => s.siteKey === siteKey
  ).length;

  const completedToday = todayStats.sessionCount || 0;
  const totalSessionsToday = completedToday + activeSiteSessionCount;

  if (totalSessionsToday >= sessionConfig.maxSessionsPerDay) {
    return {
      allowed: false,
      reason: 'limit_reached',
      sessionsToday: totalSessionsToday,
      maxSessionsPerDay: sessionConfig.maxSessionsPerDay,
      emergencyUsesLeft: getEmergencyUsesLeft(todayStats, sessionConfig)
    };
  }

  // Check cooldown from last session end
  const lastEnd = todayStats.lastSessionEndTime;
  if (lastEnd) {
    const cooldownMs = sessionConfig.cooldownBetweenSessionsSeconds * 1000;
    const elapsed = now - lastEnd;
    if (elapsed < cooldownMs) {
      const cooldownRemainingSeconds = Math.ceil((cooldownMs - elapsed) / 1000);
      return {
        allowed: false,
        reason: 'cooldown',
        cooldownRemainingSeconds,
        sessionsToday: totalSessionsToday,
        maxSessionsPerDay: sessionConfig.maxSessionsPerDay
      };
    }
  }

  return {
    allowed: false, // needs to go through intent gate first
    reason: 'intent_gate_required',
    sessionsToday: totalSessionsToday,
    maxSessionsPerDay: sessionConfig.maxSessionsPerDay,
    sessionConfig,
    emergencyUsesLeft: getEmergencyUsesLeft(todayStats, sessionConfig)
  };
}

// --- Start Session ---

export async function startSession(siteKey, tabId, intentResponse) {
  const [sessions, config] = await Promise.all([
    getActiveSessions(),
    getConfig()
  ]);

  const siteConfig = config.sites[siteKey];
  const sessionConfig = getEffectiveSessionConfig(siteConfig, config.mode);

  const sessionId = makeSessionId(siteKey, tabId);
  const now = Date.now();

  sessions[sessionId] = {
    siteKey,
    tabId,
    startTime: now,
    lastHeartbeat: now,
    maxDurationSeconds: sessionConfig.maxSessionDurationSeconds,
    intentResponse: intentResponse || 'unspecified'
  };

  await saveActiveSessions(sessions);
  return { sessionId, maxDurationSeconds: sessionConfig.maxSessionDurationSeconds };
}

// --- Heartbeat ---

export async function heartbeat(sessionId, tabId) {
  const sessions = await getActiveSessions();
  const session = sessions[sessionId];

  if (!session || session.tabId !== tabId) {
    return { valid: false };
  }

  const now = Date.now();
  const elapsed = Math.floor((now - session.startTime) / 1000);
  const timeLeft = Math.max(0, session.maxDurationSeconds - elapsed);

  if (timeLeft <= 0) {
    await endSession(sessionId, tabId);
    return { valid: false, reason: 'expired' };
  }

  session.lastHeartbeat = now;
  sessions[sessionId] = session;
  await saveActiveSessions(sessions);

  return { valid: true, timeLeft };
}

// --- End Session ---

export async function endSession(sessionId, tabId) {
  const sessions = await getActiveSessions();
  const session = sessions[sessionId];
  if (!session) return;

  if (session.tabId !== tabId) return; // safety check

  const siteKey = session.siteKey;
  const todayStats = await getTodayStats(siteKey);

  await finalizeSession(sessionId, session, sessions, todayStats, siteKey);
  delete sessions[sessionId];

  await saveActiveSessions(sessions);
  await saveTodayStats(siteKey, todayStats);
}

async function finalizeSession(sessionId, session, sessions, todayStats, siteKey) {
  const now = Date.now();
  const durationSeconds = Math.floor((now - session.startTime) / 1000);

  if (!todayStats.sessions) todayStats.sessions = [];
  todayStats.sessions.push({
    id: sessionId,
    start: session.startTime,
    end: now,
    durationSeconds,
    intentResponse: session.intentResponse
  });

  todayStats.totalTimeSeconds = (todayStats.totalTimeSeconds || 0) + durationSeconds;
  todayStats.sessionCount = (todayStats.sessionCount || 0) + 1;
  todayStats.lastSessionEndTime = now;
}

// --- Emergency Access ---

export async function requestEmergencyAccess(siteKey, tabId) {
  const [todayStats, config] = await Promise.all([
    getTodayStats(siteKey),
    getConfig()
  ]);

  const siteConfig = config.sites[siteKey];
  if (!siteConfig) return { granted: false };

  const sessionConfig = siteConfig.sessionConfig;
  const usesLeft = getEmergencyUsesLeft(todayStats, sessionConfig);

  if (usesLeft <= 0) return { granted: false, usesLeft: 0 };

  // Deduct emergency use
  todayStats.emergencyUsesUsed = (todayStats.emergencyUsesUsed || 0) + 1;
  await saveTodayStats(siteKey, todayStats);

  // Start a special emergency session
  const sessions = await getActiveSessions();
  const sessionId = `EMERGENCY::${makeSessionId(siteKey, tabId)}`;
  const now = Date.now();
  const duration = sessionConfig.emergencyAccessDurationSeconds || 600;

  sessions[sessionId] = {
    siteKey,
    tabId,
    startTime: now,
    lastHeartbeat: now,
    maxDurationSeconds: duration,
    intentResponse: 'emergency'
  };

  await saveActiveSessions(sessions);

  return {
    granted: true,
    sessionId,
    durationSeconds: duration,
    usesLeft: usesLeft - 1
  };
}

// --- Stats Helper ---

export async function getAllTodayStats(sitesConfig) {
  const today = todayKey();
  const result = {};

  for (const siteKey of Object.keys(sitesConfig)) {
    result[siteKey] = await getTodayStats(siteKey);
  }

  return result;
}

// --- Utilities ---

function getEmergencyUsesLeft(todayStats, sessionConfig) {
  const maxUses = sessionConfig.emergencyAccessPerDay || 2;
  const usedToday = todayStats.emergencyUsesUsed || 0;
  return Math.max(0, maxUses - usedToday);
}

// Called by alarm to clean stale sessions and update stats
export async function periodicCleanup() {
  const sessions = await getActiveSessions();
  const now = Date.now();
  let changed = false;

  for (const [id, session] of Object.entries(sessions)) {
    // Clean stale sessions
    if (now - session.lastHeartbeat > STALE_SESSION_THRESHOLD_MS) {
      const todayStats = await getTodayStats(session.siteKey);
      await finalizeSession(id, session, sessions, todayStats, session.siteKey);
      await saveTodayStats(session.siteKey, todayStats);
      delete sessions[id];
      changed = true;
    }
  }

  if (changed) await saveActiveSessions(sessions);
}
