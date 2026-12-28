// Folder-name rules only, no browser:  node --test test/unit.test.mjs

import assert from "node:assert/strict";
import { test } from "node:test";
import { folderFor, mainSite } from "../extension/site.js";

test("uses the page you were on, not the CDN", () => {
  const item = {
    referrer: "https://github.com/",
    url: "https://github.com/a/b/releases/download/v1/b.zip",
    finalUrl: "https://release-assets.githubusercontent.com/b.zip",
  };
  assert.equal(folderFor(item), "github.com");
});

test("no page known: uses the file's own link, before redirects", () => {
  assert.equal(
    folderFor({ referrer: "", url: "https://cdn.files.net/a.zip", finalUrl: "https://cdn.files.net/a.zip" }),
    "files.net",
  );
  assert.equal(
    folderFor({ url: "https://github.com/b.zip", finalUrl: "https://x.githubusercontent.com/b.zip" }),
    "github.com",
  );
});

test("subdomains share the main site's folder", () => {
  for (const [host, site] of [
    ["example.com", "example.com"],
    ["www.example.com", "example.com"],
    ["docs.example.com", "example.com"],
    ["a.b.c.example.com", "example.com"],
    ["example.com.", "example.com"],
    ["www.kra.go.ke", "kra.go.ke"],
    ["shop.jumia.co.ke", "jumia.co.ke"],
    ["news.bbc.co.uk", "bbc.co.uk"],
    ["a.b.shop.ck", "b.shop.ck"], // wildcard rule *.ck
    ["www.ck", "www.ck"], // its exception !www.ck
    ["a.www.ck", "www.ck"],
  ]) {
    assert.equal(mainSite(host), site, host);
  }
});

test("hosts that are not ordinary domains", () => {
  assert.equal(mainSite("localhost"), "localhost");
  assert.equal(mainSite("192.168.1.10"), "192.168.1.10");
  assert.equal(mainSite("[::1]"), "ipv6---1");
});

test("a file generated inside a page belongs to that page's site", () => {
  assert.equal(folderFor({ referrer: "", url: "blob:https://app.example.com/123" }), "example.com");
});

test("unidentifiable sources go to Other", () => {
  for (const url of ["data:text/plain,hi", "file:///tmp/a.txt", "blob:null/123", "about:blank", "", undefined]) {
    assert.equal(folderFor({ referrer: "", url, finalUrl: url }), "Other", String(url));
  }
});
