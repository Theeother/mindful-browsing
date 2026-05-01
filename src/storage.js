// src/storage.js — Storage abstraction and default configuration

export const DEFAULT_CONFIG = {
  mode: 'work', // 'work' | 'chill'
  settingsPassword: null,
  settingsChangeCooldownSeconds: 300, // 5 min before settings take effect
  pendingChanges: [],

  sites: {
    'instagram.com': {
      name: 'Instagram',
      enabled: true,
      // Rules evaluated top-to-bottom; first match wins
      pathRules: [
        { id: 'ig-direct',   pattern: '/direct*',  action: 'allow' },
        { id: 'ig-block',    pattern: '/*',         action: 'block' }
      ],
      redirectTo: '/direct/inbox/',
      elementBlocking: {
        feed: true,
        reels: true,
        explore: true,
        suggestedPosts: true,
        stories: false
      },
      sessionConfig: {
        maxSessionsPerDay: 5,
        maxSessionDurationSeconds: 300,   // 5 min
        cooldownBetweenSessionsSeconds: 1800, // 30 min
        emergencyAccessPerDay: 2,
        emergencyAccessDurationSeconds: 600
      },
      friction: {
        enabled: true,
        intentGate: true,
        delaySeconds: 5,
        requirePhrase: false,
        confirmPhrase: 'I am being intentional',
        showStats: true
      },
      workMode: {
        maxSessionsPerDay: 3,
        maxSessionDurationSeconds: 180,
        cooldownBetweenSessionsSeconds: 3600
      },
      chillMode: {
        maxSessionsPerDay: 10,
        maxSessionDurationSeconds: 600,
        cooldownBetweenSessionsSeconds: 600
      }
    },

    'youtube.com': {
      name: 'YouTube',
      enabled: true,
      pathRules: [
        { id: 'yt-subs',    pattern: '/feed/subscriptions', action: 'allow' },
        { id: 'yt-search',  pattern: '/results*',           action: 'allow' },
        { id: 'yt-watch',   pattern: '/watch*',             action: 'allow' },
        { id: 'yt-channel', pattern: '/channel/*',          action: 'allow' },
        { id: 'yt-user',    pattern: '/@*',                 action: 'allow' },
        { id: 'yt-playlist',pattern: '/playlist*',          action: 'allow' },
        { id: 'yt-block',   pattern: '/*',                  action: 'block' }
      ],
      redirectTo: '/feed/subscriptions',
      elementBlocking: {
        homepage: true,
        recommendations: true,
        sidebar: true,
        endScreen: true,
        comments: false,
        shorts: true
      },
      sessionConfig: {
        maxSessionsPerDay: 8,
        maxSessionDurationSeconds: 900,
        cooldownBetweenSessionsSeconds: 900,
        emergencyAccessPerDay: 2,
        emergencyAccessDurationSeconds: 600
      },
      friction: {
        enabled: true,
        intentGate: true,
        delaySeconds: 3,
        requirePhrase: false,
        confirmPhrase: 'I am watching with purpose',
        showStats: true
      },
      workMode: {
        maxSessionsPerDay: 4,
        maxSessionDurationSeconds: 600,
        cooldownBetweenSessionsSeconds: 1800
      },
      chillMode: {
        maxSessionsPerDay: 15,
        maxSessionDurationSeconds: 1800,
        cooldownBetweenSessionsSeconds: 300
      }
    },

    'reddit.com': {
      name: 'Reddit',
      enabled: true,
      pathRules: [
        { id: 'rd-block', pattern: '/*', action: 'block' }
      ],
      redirectTo: '/',
      elementBlocking: {
        feed: true,
        sidebar: true,
        promoted: true
      },
      sessionConfig: {
        maxSessionsPerDay: 5,
        maxSessionDurationSeconds: 300,
        cooldownBetweenSessionsSeconds: 1800,
        emergencyAccessPerDay: 1,
        emergencyAccessDurationSeconds: 300
      },
      friction: {
        enabled: true,
        intentGate: true,
        delaySeconds: 5,
        requirePhrase: false,
        confirmPhrase: 'I have a specific reason',
        showStats: true
      },
      workMode: {
        maxSessionsPerDay: 2,
        maxSessionDurationSeconds: 180,
        cooldownBetweenSessionsSeconds: 3600
      },
      chillMode: {
        maxSessionsPerDay: 8,
        maxSessionDurationSeconds: 600,
        cooldownBetweenSessionsSeconds: 600
      }
    }
  }
};

// --- Helpers ---

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

// --- Config ---

export async function getConfig() {
  const result = await chrome.storage.local.get('config');
  if (!result.config) return DEFAULT_CONFIG;
  // Deep merge to pick up any new default keys added in updates
  return deepMerge(DEFAULT_CONFIG, result.config);
}

export async function setConfig(config) {
  await chrome.storage.local.set({ config });
}

export async function updateSiteConfig(siteKey, updates) {
  const config = await getConfig();
  config.sites[siteKey] = { ...config.sites[siteKey], ...updates };
  await setConfig(config);
}

export async function getSiteConfig(siteKey) {
  const config = await getConfig();
  return config.sites[siteKey] || null;
}

// --- Stats ---

export async function getStats() {
  const result = await chrome.storage.local.get('stats');
  return result.stats || {};
}

export async function getTodayStats(siteKey) {
  const stats = await getStats();
  const today = todayKey();
  return stats[today]?.[siteKey] || {
    sessions: [],
    totalTimeSeconds: 0,
    sessionCount: 0,
    emergencyUsesLeft: null // null = use config default
  };
}

export async function saveTodayStats(siteKey, siteStats) {
  const stats = await getStats();
  const today = todayKey();
  if (!stats[today]) stats[today] = {};
  stats[today][siteKey] = siteStats;

  // Prune stats older than 30 days
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  for (const key of Object.keys(stats)) {
    if (new Date(key) < thirtyDaysAgo) delete stats[key];
  }

  await chrome.storage.local.set({ stats });
}

// --- Active Sessions ---

export async function getActiveSessions() {
  const result = await chrome.storage.local.get('activeSessions');
  return result.activeSessions || {};
}

export async function saveActiveSessions(sessions) {
  await chrome.storage.local.set({ activeSessions: sessions });
}

// --- Pending Settings Changes (anti-cheat cooldown) ---

export async function getPendingChanges() {
  const result = await chrome.storage.local.get('pendingChanges');
  return result.pendingChanges || [];
}

export async function addPendingChange(change, applyAtTimestamp) {
  const changes = await getPendingChanges();
  changes.push({ change, applyAt: applyAtTimestamp, id: Date.now() });
  await chrome.storage.local.set({ pendingChanges: changes });
}

export async function processPendingChanges() {
  const changes = await getPendingChanges();
  const now = Date.now();
  const ready = changes.filter(c => c.applyAt <= now);
  const pending = changes.filter(c => c.applyAt > now);
  await chrome.storage.local.set({ pendingChanges: pending });
  return ready;
}

// --- Utilities ---

function deepMerge(base, override) {
  const result = { ...base };
  for (const key of Object.keys(override)) {
    if (
      override[key] !== null &&
      typeof override[key] === 'object' &&
      !Array.isArray(override[key]) &&
      typeof base[key] === 'object' &&
      base[key] !== null &&
      !Array.isArray(base[key])
    ) {
      result[key] = deepMerge(base[key], override[key]);
    } else {
      result[key] = override[key];
    }
  }
  return result;
}
