# Architecture Overview

## Component map

```
┌─────────────────────────────────────────────────────────────┐
│                     Chrome Browser                          │
│                                                             │
│  ┌─────────────┐   messages    ┌──────────────────────────┐ │
│  │  Content    │◄─────────────►│   Background             │ │
│  │  Script     │               │   Service Worker         │ │
│  │             │               │                          │ │
│  │ - URL check │               │  ┌────────────────────┐  │ │
│  │ - Overlays  │               │  │  rulesEngine.js    │  │ │
│  │ - DOM hide  │               │  │  sessionTracker.js │  │ │
│  │ - Timer     │               │  │  storage.js        │  │ │
│  │ - Heartbeat │               │  └────────────────────┘  │ │
│  └─────────────┘               └──────────────────────────┘ │
│                                          │                  │
│  ┌─────────────┐  messages               │ chrome.storage   │
│  │   Popup     │◄───────────────────────►│                  │
│  │  (popup.js) │                         ▼                  │
│  └─────────────┘               ┌──────────────────────────┐ │
│                                │   chrome.storage.local   │ │
│  ┌─────────────┐  messages     │                          │ │
│  │   Options   │◄─────────────►│  - config (rules, sites) │ │
│  │ (options.js)│               │  - stats (daily history) │ │
│  └─────────────┘               │  - activeSessions        │ │
│                                │  - pendingChanges        │ │
│                                └──────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
```

---

## Data flow — page visit

```
User navigates to instagram.com/reels/
        │
        ▼
contentScript.js  →  chrome.runtime.sendMessage('GET_STATUS', url)
        │
        ▼
background.js:handleGetStatus()
  → evaluateURL(url, config.sites)     [rulesEngine.js]
      → getSiteKey('instagram.com')    → 'instagram.com'
      → evaluatePath('/reels/', rules) → 'block'
  → return { action: 'block', redirectTo: '/direct/inbox/', ... }
        │
        ▼
contentScript.js:showBlockedOverlay(status)
  → Renders overlay with redirect button
  → User clicks "Go to allowed area"
  → window.location.href = '/direct/inbox/'
        │
        ▼
contentScript.js re-evaluates new URL
  → evaluatePath('/direct/inbox/', rules) → 'allow'
  → getSessionStatus('instagram.com', tabId) [sessionTracker.js]
      → No active session, cooldown passed, under daily limit
      → return { reason: 'intent_gate_required' }
  → return { action: 'intent_gate', friction, ... }
        │
        ▼
contentScript.js:showIntentGate(status)
  → Renders modal (intent options, delay bar)
  → User selects "Check messages", waits 5s, clicks Confirm
        │
        ▼
contentScript.js → sendMessage('SESSION_START', { siteKey, intentResponse })
        │
        ▼
background.js:handleSessionStart()
  → sessionTracker.startSession('instagram.com', tabId, 'messaging')
      → Stores session in activeSessions
      → Returns { sessionId, maxDurationSeconds: 300 }
        │
        ▼
contentScript.js
  → showTimer()        — countdown widget appears top-right
  → startHeartbeat()   — pings background every 15s
  → applyElementBlocking(rules, siteKey)
      → blockInstagram({ feed: true, reels: true, ... })
      → Injects CSS rules hiding Instagram feed elements
```

---

## Module responsibilities

### `src/storage.js`
Pure storage abstraction. No business logic.
- `DEFAULT_CONFIG` — the canonical default config object
- `getConfig()` / `setConfig()` — full config CRUD
- `getTodayStats(siteKey)` / `saveTodayStats()` — daily session statistics
- `getActiveSessions()` / `saveActiveSessions()` — in-progress session map
- `getPendingChanges()` / `addPendingChange()` — anti-cheat queue

### `src/rulesEngine.js`
Stateless URL evaluation. No storage access.
- `getSiteKey(hostname)` — extracts registrable domain
- `evaluatePath(pathname, rules)` — first-match rule evaluation with wildcard support
- `evaluateURL(url, sitesConfig)` — combines both into one call
- `getEffectiveSessionConfig(siteConfig, mode)` — applies work/chill mode overrides

### `src/sessionTracker.js`
Session lifecycle management.
- `getSessionStatus(siteKey, tabId)` — full status check (active session, cooldown, limit)
- `startSession(siteKey, tabId, intentResponse)` — creates new session record
- `heartbeat(sessionId, tabId)` — extends session keep-alive, checks expiry
- `endSession(sessionId, tabId)` — finalises session, updates stats
- `requestEmergencyAccess(siteKey, tabId)` — grants time-limited override
- `periodicCleanup()` — removes stale sessions (no heartbeat for 3 min)

### `src/background.js`
Service worker entry point. Orchestrates all other modules.
- Listens: `chrome.runtime.onMessage`, `chrome.tabs.onRemoved`, `chrome.webNavigation.onBeforeNavigate`, `chrome.alarms.onAlarm`
- Routes all messages from content scripts, popup, and options page
- Manages badge updates (session count shown on extension icon)
- Processes pending settings changes on the cooldown alarm

### `content/contentScript.js`
Self-contained IIFE. No ES module imports (Chrome limitation).
- `evaluatePage()` — called on load and SPA URL changes
- `showIntentGate()` / `showBlockedOverlay()` / `showCooldownOverlay()` etc. — overlay rendering
- `applyElementBlocking()` — dispatches to site-specific blocking functions
- `blockInstagram()` / `blockYouTube()` / `blockReddit()` — CSS injection per site
- `showTimer()` — countdown widget management
- `startHeartbeat()` — periodic session ping to background

---

## Storage schema

```javascript
// chrome.storage.local

{
  config: {
    mode: 'work',                    // 'work' | 'chill'
    settingsPassword: null,          // base64-encoded password or null
    settingsChangeCooldownSeconds: 300,
    sites: {
      'instagram.com': {
        name: 'Instagram',
        enabled: true,
        pathRules: [
          { id: 'ig-direct', pattern: '/direct*', action: 'allow' },
          { id: 'ig-block',  pattern: '/*',       action: 'block' }
        ],
        redirectTo: '/direct/inbox/',
        elementBlocking: { feed: true, reels: true, ... },
        sessionConfig: { maxSessionsPerDay: 5, maxSessionDurationSeconds: 300, ... },
        workMode:  { maxSessionsPerDay: 3, ... },
        chillMode: { maxSessionsPerDay: 10, ... },
        friction:  { enabled: true, intentGate: true, delaySeconds: 5, ... }
      }
      // more sites...
    }
  },

  stats: {
    '2024-01-15': {                  // ISO date key
      'instagram.com': {
        sessions: [
          { id, start, end, durationSeconds, intentResponse }
        ],
        totalTimeSeconds: 480,
        sessionCount: 3,
        lastSessionEndTime: 1705000000000,
        emergencyUsesUsed: 0
      }
    }
    // older dates pruned after 30 days
  },

  activeSessions: {
    'instagram.com::123::1705000000000': {
      siteKey: 'instagram.com',
      tabId: 123,
      startTime: 1705000000000,
      lastHeartbeat: 1705000100000,
      maxDurationSeconds: 300,
      intentResponse: 'messaging'
    }
  },

  pendingChanges: [
    { id: 123456, change: { ...newConfig }, applyAt: 1705000300000 }
  ]
}
```

---

## Message protocol

All messages use `chrome.runtime.sendMessage` with a `type` field.

| Type | Direction | Payload | Response |
|---|---|---|---|
| `GET_STATUS` | content → bg | `{ url }` | `{ action, siteKey, ... }` |
| `SESSION_START` | content → bg | `{ siteKey, intentResponse }` | `{ sessionId, maxDurationSeconds }` |
| `SESSION_HEARTBEAT` | content → bg | `{ sessionId }` | `{ valid, timeLeft }` |
| `SESSION_END` | content → bg | `{ sessionId }` | `{ ok }` |
| `EMERGENCY_ACCESS` | content/popup → bg | `{ siteKey }` | `{ granted, sessionId, durationSeconds, usesLeft }` |
| `GET_POPUP_DATA` | popup → bg | `{}` | `{ mode, sites: { ... } }` |
| `SET_MODE` | popup → bg | `{ mode }` | `{ ok, mode }` |
| `GET_CONFIG` | options → bg | `{}` | full config object |
| `SAVE_CONFIG` | options → bg | `{ config, bypassCooldown? }` | `{ ok, applied, applyAt? }` |
| `VERIFY_PASSWORD` | options → bg | `{ password }` | `{ valid }` |
| `SET_PASSWORD` | options → bg | `{ password }` | `{ ok }` |
| `SESSION_EXPIRED` | bg → content | `{}` | — |
| `CONFIG_UPDATED` | bg/popup → content | `{}` | — |

---

## SPA navigation handling

Instagram and YouTube are single-page applications. The content script intercepts navigation via:

1. **`history.pushState` / `replaceState` wrapping** — wrapped immediately on injection to fire a custom `mb-urlchange` event
2. **`popstate` listener** — catches browser back/forward
3. **`MutationObserver`** — re-runs element blocking as new DOM nodes are added

This means the content script correctly re-evaluates session state whenever the URL changes without a full page reload.

---

## Anti-cheat design

The anti-cheat system works at the application layer (not the browser level):

1. **Settings cooldown** — `SAVE_CONFIG` messages are queued as `pendingChanges` in storage with a future `applyAt` timestamp. A 1-minute alarm processes the queue and applies ready changes.
2. **Password gate** — The options page verifies the password before rendering. The password is stored as a base64 string (not cryptographically secure — this is intentional friction, not real security).
3. **Bypass limitation** — A determined user can always disable the extension via `chrome://extensions/`. This is unavoidable; the goal is to add friction for impulsive decisions, not to enforce hard restrictions.
