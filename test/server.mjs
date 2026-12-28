// A small test website with one download link per case.
//
// By hand, in your own browser:
//   node test/server.mjs      then open http://www.shop.localhost:8123
//
// Names ending in .localhost always point at your own machine, so this works
// offline and nothing leaves the laptop.

import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const LOCAL_SITES = { shop: "shop.localhost", other: "other.localhost", cdn: "cdn.localhost" };

/** One entry per link. `folder` and `file` are where it must end up. */
export function cases(sites, port, isFirefox) {
  const at = (host, path) => `http://${host}:${port}${path}`;
  const { shop, other, cdn } = sites;
  const page = at(`www.${shop}`, "/");
  const strictPage = at(`www.${shop}`, "/private"); // tells nobody where you came from
  return [
    { id: "new-site", what: "New site: creates its folder", page, href: "/get/first.txt", folder: shop, file: "first.txt" },
    { id: "same-site", what: "Same site again: same folder", page, href: "/get/second.txt", folder: shop, file: "second.txt" },
    { id: "second-site", what: "A different site: its own folder", page: at(other, "/"), href: "/get/other.txt", folder: other, file: "other.txt" },
    { id: "cdn", what: "File served by a CDN: folder of the page you were on", page, href: at(`eu.${cdn}`, "/get/cdn.txt"), folder: shop, file: "cdn.txt" },
    { id: "cdn-redirect", what: "Link redirects to a CDN", page, href: `/go?to=${encodeURIComponent(at(cdn, "/get/redirected.txt"))}`, folder: shop, file: "redirected.txt" },
    { id: "no-page", what: "Address pasted into a new tab: the file's own domain", paste: at(`eu.${cdn}`, "/get/pasted.txt"), folder: cdn, file: "pasted.txt" },
    { id: "cdn-no-page", what: isFirefox ? "Page hides itself: Firefox still knows it" : "Page hides itself: the file's own domain", page: strictPage, href: at(`eu.${cdn}`, "/get/no-page.txt"), folder: isFirefox ? shop : cdn, file: "no-page.txt" },
    { id: "subdomain", what: "Subdomain docs. shares the main folder", page: at(`docs.${shop}`, "/"), href: "/get/docs.txt", folder: shop, file: "docs.txt" },
    { id: "same-name", what: "Same file name again: both kept", page, href: "/get/first.txt", folder: shop, file: "first (1).txt" },
    { id: "blob", what: "File generated inside the page", page, href: "blob:", folder: shop, file: "generated.txt" },
    { id: "unknown", what: "No identifiable site: Other", page: strictPage, href: "data:text/plain,hello", folder: "Other", file: "unknown.txt" },
  ];
}

export function startServer({ sites = LOCAL_SITES, port = 0 } = {}) {
  let served = 0;
  const server = createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith("/get/")) {
      const name = url.pathname.slice("/get/".length);
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
      res.end(`download number ${++served}\n`); // different every time
    } else if (url.pathname === "/go") {
      res.writeHead(302, { Location: url.searchParams.get("to") }).end();
    } else if (url.pathname === "/" || url.pathname === "/private") {
      if (url.pathname === "/private") res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(render(cases(sites, server.address().port, /Firefox/.test(req.headers["user-agent"])), url.href));
    } else {
      res.writeHead(404).end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

function render(list, here) {
  const rows = list.map((c) => {
    const link = c.paste
      ? `paste <code>${c.paste}</code>`
      : c.page !== here
        ? `<a href="${c.page}">go to the page for this one</a>`
        : c.href === "blob:"
          ? `<a id="${c.id}" class="blob" download="${c.file}">download</a>`
          : `<a id="${c.id}" href="${c.href}"${c.href.startsWith("data:") ? ` download="${c.file}"` : ""}>download</a>`;
    return `<tr><td>${c.what}<td>${link}<td><code>${c.folder}/${c.file}</code>`;
  });
  return `<!doctype html><meta charset="utf-8"><title>Download test</title>
<style>body{font:16px system-ui;margin:2rem}td,th{padding:.4rem 1rem .4rem 0;text-align:left}</style>
<h1>Download test</h1>
<p>You are on <code>${here}</code>. Do each one once, top to bottom, and compare with the last column.</p>
<table><tr><th>Case<th>Link<th>Must appear in Downloads as${rows.join("")}</table>
<script>
for (const a of document.querySelectorAll(".blob"))
  a.href = URL.createObjectURL(new Blob(["made in the page"]));
</script>`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await startServer({ port: 8123 });
  console.log(`Open http://www.${LOCAL_SITES.shop}:8123  (Ctrl+C to stop)`);
}
