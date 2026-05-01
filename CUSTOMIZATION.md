# Customization Guide

## Adding a new site

### Via the options UI (easiest)

1. Open the extension options (⚙️ in the popup)
2. Go to **Sites** → click **"+ Add site"**
3. Enter the domain (e.g. `linkedin.com`)
4. Configure path rules, session limits, and friction
5. Click **"Save site"** → **"Save changes"**

### Via code (for advanced control)

Add a new entry to `DEFAULT_CONFIG.sites` in `src/storage.js`:

```javascript
'linkedin.com': {
  name: 'LinkedIn',
  enabled: true,
  pathRules: [
    { id: 'li-messages', pattern: '/messaging/*', action: 'allow' },
    { id: 'li-jobs',     pattern: '/jobs/*',      action: 'allow' },
    { id: 'li-block',    pattern: '/*',            action: 'block' }
  ],
  redirectTo: '/messaging/',
  elementBlocking: {
    feed: true,
    suggestions: true
  },
  sessionConfig: {
    maxSessionsPerDay: 3,
    maxSessionDurationSeconds: 300,
    cooldownBetweenSessionsSeconds: 3600,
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
  workMode: { maxSessionsPerDay: 1, maxSessionDurationSeconds: 180, cooldownBetweenSessionsSeconds: 7200 },
  chillMode: { maxSessionsPerDay: 5, maxSessionDurationSeconds: 600, cooldownBetweenSessionsSeconds: 1800 }
}
```

Then add the domain to `manifest.json` → `host_permissions` and `content_scripts.matches`:

```json
"*://*.linkedin.com/*"
```

---

## Adding path rules

Path rules use simple wildcard patterns. Rules are evaluated **top to bottom** — the first match wins.

| Pattern | Matches |
|---|---|
| `/direct/*` | Any path starting with `/direct/` |
| `/watch*` | `/watch?v=abc`, `/watch/anything` |
| `/feed/subscriptions` | Exact path only |
| `/*` | Everything (catch-all) |
| `/results*` | Search results + any suffix |

**Rule actions:**
- `allow` — permit access, proceed to session tracking
- `block` — show blocked overlay, redirect to `redirectTo`

**Example — allow only specific YouTube paths:**
```json
[
  { "pattern": "/feed/subscriptions", "action": "allow" },
  { "pattern": "/watch*",             "action": "allow" },
  { "pattern": "/results*",           "action": "allow" },
  { "pattern": "/@*",                 "action": "allow" },
  { "pattern": "/*",                  "action": "block" }
]
```

---

## Adding element blocking for a new site

Element blocking is implemented in `content/contentScript.js` inside the `blockElements()` dispatcher:

```javascript
function blockElements(rules, siteKey) {
  if (rules.feed || rules.sidebar) {
    if      (siteKey === 'instagram.com') blockInstagram(rules);
    else if (siteKey === 'youtube.com')   blockYouTube(rules);
    else if (siteKey === 'linkedin.com')  blockLinkedIn(rules);  // add yours here
  }
}
```

Then add your blocking function:

```javascript
function blockLinkedIn(rules) {
  if (rules.feed) {
    injectCSS('mb-li-feed', `
      .scaffold-finite-scroll__content > div { display: none !important; }
      .feed-shared-update-v2 { display: none !important; }
    `);
  }
  if (rules.suggestions) {
    injectCSS('mb-li-suggest', `
      .pymk-container { display: none !important; }
      .discovery-templates-entity-item { display: none !important; }
    `);
  }
}
```

Then add the element options to `ELEMENT_OPTIONS` in `options/options.js`:

```javascript
'linkedin.com': [
  { key: 'feed',        label: 'Home feed',        desc: 'Main post feed' },
  { key: 'suggestions', label: 'PYMK suggestions', desc: '"People you may know" widgets' }
]
```

**Finding the right CSS selectors:**
1. Open the target site
2. Right-click the element you want to hide → Inspect
3. Find a stable class name or attribute selector
4. Test in DevTools Console: `document.querySelectorAll('.your-selector').forEach(e => e.style.display='none')`
5. Add it to the appropriate `blockX()` function with `injectCSS()`

---

## Adding custom intent options

Edit `getIntentOptions()` in `content/contentScript.js`:

```javascript
function getIntentOptions(siteKey) {
  const options = {
    'linkedin.com': [
      { value: 'jobs',      emoji: '💼', label: 'Job search' },
      { value: 'messages',  emoji: '💬', label: 'Check messages' },
      { value: 'learning',  emoji: '📚', label: 'Professional development' },
      { value: 'casual',    emoji: '🌀', label: 'Just scrolling' }
    ],
    // ...existing sites
  };
  return options[siteKey] || [ ... ];
}
```

---

## Modifying session limits

### Per-site via options page
Open settings → Sites → click a site → **Session limits** tab.

### Per-site via code (in `src/storage.js`)
Edit the `sessionConfig`, `workMode`, and `chillMode` objects:

```javascript
sessionConfig: {
  maxSessionsPerDay: 5,         // total sessions allowed per day
  maxSessionDurationSeconds: 300,  // each session lasts at most this long
  cooldownBetweenSessionsSeconds: 1800, // must wait this long between sessions
  emergencyAccessPerDay: 2,     // emergency override uses per day
  emergencyAccessDurationSeconds: 600   // duration of emergency sessions
}
```

---

## Adjusting friction settings

### Disable friction entirely for a site
In options → Sites → click site → Friction tab → uncheck "Enable friction"

### Require a confirmation phrase
Enable "Require confirmation phrase" and set the phrase to something specific to your use case:
- `"I checked my calendar and this is allowed"`
- `"I have a specific link I need to visit"`
- `"This is for work purposes only"`

### Set a longer delay
Increase "Delay before access" to 10, 20, or 30 seconds. This is enough to let an impulsive urge pass.

---

## Changing mode presets

The Work/Chill mode names are fixed, but you can override the limits per site in the **Modes** section of settings (or in `workMode` / `chillMode` in the config).

If you want to add a third mode (e.g. "Weekend"), you'd need to:
1. Add a `weekendMode` field to each site config in `storage.js`
2. Add a third button to the mode toggle in `popup/popup.html`
3. Update `getEffectiveSessionConfig()` in `rulesEngine.js` to handle `'weekend'`
4. Update `handleSetMode()` in `background.js`

---

## Disabling the anti-cheat cooldown

Set `settingsChangeCooldownSeconds` to `0` in options → Anti-cheat → Settings change cooldown → "Instant (no cooldown)".

Or in `src/storage.js` DEFAULT_CONFIG:
```javascript
settingsChangeCooldownSeconds: 0
```

---

## Exporting and restoring your config

Options → Data → **Export configuration** saves a JSON file.

To restore: Options → Data → **Import configuration** → select the file.

This is useful for:
- Backing up before changes
- Sharing your config across devices (manually copy the file)
- Resetting to defaults (delete the import, use fresh install)
