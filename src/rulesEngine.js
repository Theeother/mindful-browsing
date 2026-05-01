// src/rulesEngine.js — URL path rule matching engine

/**
 * Converts a rule pattern (with wildcards) to a RegExp.
 * Supported wildcards:
 *   *  → matches any sequence of characters (not crossing slashes by default,
 *          but for simplicity we allow crossing slashes — easier for users)
 *   ** → explicitly any sequence including slashes (alias for *)
 */
function patternToRegex(pattern) {
  // Escape regex special chars except *
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '.+')
    .replace(/\*/g, '[^?#]*');

  // Anchor: pattern must match from start, allow trailing query/hash
  return new RegExp('^' + escaped + '([?#].*)?$');
}

/**
 * Extracts the site key (registrable domain) from a hostname.
 * e.g. "www.instagram.com" → "instagram.com"
 *      "m.youtube.com"     → "youtube.com"
 */
export function getSiteKey(hostname) {
  if (!hostname) return null;
  const parts = hostname.replace(/^www\./, '').split('.');
  // Return last two parts: "youtube.com", "reddit.com", etc.
  if (parts.length >= 2) return parts.slice(-2).join('.');
  return hostname;
}

/**
 * Evaluates path rules for a given pathname.
 * Rules are checked top-to-bottom; first match wins.
 *
 * @param {string} pathname  - e.g. "/direct/inbox/"
 * @param {Array}  pathRules - array of { pattern, action }
 * @returns {'allow'|'block'|null} null = no rule matched (allow by default)
 */
export function evaluatePath(pathname, pathRules) {
  if (!pathRules || pathRules.length === 0) return 'allow';

  for (const rule of pathRules) {
    if (!rule.pattern || !rule.action) continue;
    const regex = patternToRegex(rule.pattern);
    if (regex.test(pathname)) {
      return rule.action; // 'allow' or 'block'
    }
  }
  return 'allow'; // default: allow if no rule matched
}

/**
 * Checks whether a URL is managed by this extension.
 *
 * @param {string} url
 * @param {Object} sitesConfig - config.sites object
 * @returns {{ siteKey: string, siteConfig: Object, pathAction: string }|null}
 */
export function evaluateURL(url, sitesConfig) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  const siteKey = getSiteKey(parsed.hostname);
  if (!siteKey) return null;

  const siteConfig = sitesConfig[siteKey];
  if (!siteConfig || !siteConfig.enabled) return null;

  const pathname = parsed.pathname || '/';
  const pathAction = evaluatePath(pathname, siteConfig.pathRules);

  return { siteKey, siteConfig, pathAction };
}

/**
 * Returns the effective session config based on current mode.
 *
 * @param {Object} siteConfig
 * @param {'work'|'chill'} mode
 */
export function getEffectiveSessionConfig(siteConfig, mode) {
  const base = { ...siteConfig.sessionConfig };
  const modeOverrides = mode === 'work' ? siteConfig.workMode : siteConfig.chillMode;
  if (modeOverrides) {
    return { ...base, ...modeOverrides };
  }
  return base;
}
