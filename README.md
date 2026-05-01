# 🧘 Mindful Browsing

A personal Chrome extension (Manifest V3) that lets you use social media and distracting sites **intentionally** — not by blocking them outright, but by adding structured access, friction, and awareness.

---

## What it does

Instead of a binary "blocked / not blocked" approach, Mindful Browsing gives you:

- **Path-level access** — allow Instagram DMs but block the feed; allow YouTube watch pages but block the homepage
- **Session-based limits** — e.g., 5 sessions per day, 5 minutes each, with a 30-minute cooldown between sessions
- **Intent gate** — before each session, you're asked *why* you're opening the site
- **Element blocking** — hides feed, reels, recommendations, and other addictive UI patterns via CSS injection
- **Friction layer** — countdown delay, confirmation phrase, and usage stats shown before access is granted
- **Work / Chill mode** — two preset limit levels you can toggle from the popup
- **Emergency access** — unlock a site for 10 minutes, limited uses per day
- **Dashboard** — popup shows today's session counts and time per site
- **Anti-cheat** — settings changes go through a configurable cooldown before applying; optional password lock

---

## Features at a glance

| Feature | Detail |
|---|---|
| Path-level rules | Wildcard patterns per site (e.g. `/direct/*`) |
| Session limits | Max sessions/day, max duration, cooldown between sessions |
| Intent gate | Modal asking why you're visiting — per-site intent options |
| Delay timer | 0–60 second delay before access is granted |
| Phrase confirmation | Type a custom phrase to proceed |
| Element blocking | Instagram feed/reels/explore, YouTube homepage/recommendations/sidebar |
| Work / Chill mode | Different limits per mode, togglable from popup |
| Emergency access | Limited daily uses, configurable duration |
| Anti-cheat cooldown | New settings take effect after a delay (default 5 min) |
| Settings password | Lock the options page with a password |
| Export / import | Backup your config as JSON |

---

## Supported sites (default)

- **Instagram** — DMs allowed, feed/reels/explore blocked
- **YouTube** — Watch, search, subscriptions allowed; homepage blocked
- **Reddit** — All paths blocked by default

You can add any site via the options page.

---

## How it works (high level)

1. You navigate to a configured site
2. The **content script** checks the current URL path against your rules
3. If the path is blocked → redirect or overlay shown
4. If the path is allowed but no active session → **intent gate** appears
5. After intent + optional delay → session starts, **countdown timer** appears
6. Addictive **DOM elements are hidden** via CSS injection
7. A **heartbeat** keeps the session alive; background ends it on expiry
8. All state is stored in `chrome.storage.local` — no backend, no cloud

---

## Files

```
mindful-browsing/
├── manifest.json
├── src/
│   ├── background.js      — Service worker, message router
│   ├── storage.js         — Storage abstraction + defaults
│   ├── rulesEngine.js     — URL path matching
│   └── sessionTracker.js  — Session lifecycle
├── content/
│   ├── contentScript.js   — Overlay, intent gate, element blocking
│   └── contentScript.css  — Overlay styles
├── popup/
│   ├── popup.html/css/js  — Dashboard
├── options/
│   ├── options.html/css/js — Settings page
├── icons/
│   └── generate-icons.html — Icon generator
├── README.md
├── SETUP.md
├── ARCHITECTURE.md
└── CUSTOMIZATION.md
```

---

See [SETUP.md](SETUP.md) to install, [ARCHITECTURE.md](ARCHITECTURE.md) for technical details, and [CUSTOMIZATION.md](CUSTOMIZATION.md) to add new sites or rules.
