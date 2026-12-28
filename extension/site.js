// Works out the folder name for a download. No browser APIs in here, so it can
// be tested with plain Node.

import { SUFFIXES } from "./suffixes.js";

export const FALLBACK_FOLDER = "Other";

const suffixes = new Set(SUFFIXES.split(" "));

/** Folder name for a Chrome DownloadItem. */
export function folderFor({ referrer, url, finalUrl }) {
  return (
    siteFromUrl(referrer) || // the page you were on
    siteFromUrl(url) || // the link itself, before any redirect
    siteFromUrl(finalUrl) || // the server that sent the file
    FALLBACK_FOLDER
  );
}

/** Main site for a URL, or null if it does not belong to a website. */
export function siteFromUrl(value) {
  let url;
  try {
    url = new URL(value);
    // Files generated inside a page look like "blob:https://example.com/<id>".
    if (url.protocol === "blob:") url = new URL(url.pathname);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return mainSite(url.hostname);
}

/** docs.example.com -> example.com, www.example.co.ke -> example.co.ke */
export function mainSite(hostname) {
  const host = hostname.replace(/\.$/, "");
  if (!host) return null;
  // IPv6: colons are not safe in folder names.
  if (host.startsWith("[")) return "ipv6-" + host.slice(1, -1).replaceAll(":", "-");
  // IPv4: keep the whole address.
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return host;

  const labels = host.split(".");
  return labels.slice(-(suffixLength(labels) + 1)).join(".");
}

// How many labels at the end are a public suffix: 1 for "com", 2 for "co.ke".
// Follows the matching rules at https://publicsuffix.org/list/
function suffixLength(labels) {
  for (let i = 0; i < labels.length; i++) {
    const name = labels.slice(i).join(".");
    const parent = labels.slice(i + 1).join(".");
    if (suffixes.has("!" + name)) return labels.length - i - 1;
    if (suffixes.has(name) || suffixes.has("*." + parent)) return labels.length - i;
  }
  return 1;
}
