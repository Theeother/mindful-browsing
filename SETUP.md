# Setup Guide

## Prerequisites

- Google Chrome (version 88+, for Manifest V3 support)
- No Node.js or build tools required — this extension runs directly from source

---

## Step 1 — Generate icons

Icons are not included as binary files. Generate them before loading the extension.

1. Open `icons/generate-icons.html` in any browser
2. Click **"Download all icons"**
3. Move the three downloaded files (`icon16.png`, `icon48.png`, `icon128.png`) into the `icons/` folder

> If you skip this step, Chrome will show an error about missing icons. The extension will still work, but you'll see a broken image in the toolbar.

---

## Step 2 — Load the extension in Chrome

1. Open Chrome and go to: `chrome://extensions/`
2. Enable **Developer mode** (toggle in the top-right corner)
3. Click **"Load unpacked"**
4. Select the `mindful-browsing/` folder (the one containing `manifest.json`)
5. The extension will appear with a 🧘 icon in your toolbar

---

## Step 3 — Pin the extension

1. Click the puzzle icon (🧩) in the Chrome toolbar
2. Click the pin icon next to "Mindful Browsing"
3. The 🧘 icon should now always be visible

---

## Step 4 — First launch

Click the 🧘 icon to open the popup dashboard.

- You'll see today's usage stats for Instagram, YouTube, and Reddit
- Toggle between **Work** and **Chill** mode using the buttons at the top
- Click **⚙️** (settings) to open the options page and customise rules

---

## Step 5 — Test it

### Test path blocking (Instagram)
1. Navigate to `https://www.instagram.com/`
2. You should see an **"Opening Instagram"** intent gate modal
3. Select an intent (e.g. "Check messages"), wait for the delay, and confirm
4. You'll be redirected to `/direct/inbox/` (the only allowed path)

### Test element blocking (YouTube)
1. Navigate to `https://www.youtube.com/watch?v=dQw4w9WgXcQ`
2. The video plays normally, but sidebar recommendations are hidden

### Test session limits
1. Open the options page and reduce session limits to 1 session / 30 seconds
2. Navigate to Instagram, start a session
3. Watch the countdown timer in the top-right corner
4. When it hits 0, the session ends and the overlay reappears

---

## Updating the extension after code changes

When you edit source files:
1. Go to `chrome://extensions/`
2. Click the reload button (↻) on the Mindful Browsing card
3. Reload any open tabs you want to test

> Service worker changes (background.js and modules) require the extension to be reloaded. Content script changes take effect on the next page load.

---

## Troubleshooting

### "Could not load background script"
- Make sure all files referenced in `manifest.json` exist
- Check that `src/background.js`, `src/storage.js`, `src/rulesEngine.js`, `src/sessionTracker.js` are all present

### Intent gate not appearing
- Verify the site is enabled in the options page
- Check that path rules are set (e.g., `/*` → block)
- Open DevTools on the page → Console → look for `[MB]` logs

### Sessions not persisting across browser restart
- This is by design for in-progress sessions. Completed session stats persist normally.

### "Extension context invalidated"
- This happens after the extension is reloaded while a tab is open. Reload the tab.

---

## Disabling temporarily

To pause the extension without uninstalling:
1. Go to `chrome://extensions/`
2. Toggle the blue switch on the Mindful Browsing card to disable it

> Note: The anti-cheat cooldown only applies to in-extension settings changes. Chrome's own extension toggle bypasses it. This is a known limitation of browser extensions.
