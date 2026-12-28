# Downloads by Site

Each new download goes into a folder named after the website it came from:

    Downloads/github.com/project.zip
    Downloads/kra.go.ke/form.pdf
    Downloads/Other/unknown.txt

There are two versions, because the browsers allow different things:

- **Firefox** saves the file to Downloads as usual. When it is complete, the
  extension asks a small local helper to move it.
- **Chrome, Chromium and Brave** save straight into the right folder. No helper.

## Install in Firefox (Arch Linux)

    git clone https://github.com/anyonaZ/downloads-by-site.git
    cd downloads-by-site/firefox
    makepkg -si

Then restart Firefox. "Downloads by Site" should be listed and on in
`about:addons`. If it is off, switch it on.

This builds a normal pacman package. It has to be installed system-wide because
Firefox only accepts extensions signed by Mozilla, and Arch's Firefox makes an
exception for ones installed by the system. Mozilla's own build, Flatpak and
Snap do not. To uninstall:

    sudo pacman -R firefox-downloads-by-site

## Install in Chrome, Chromium or Brave

1. Put this folder somewhere permanent, for example `~/apps/downloads-by-site`.
   The browser reads the extension from there every time it starts.
2. Open `chrome://extensions` (`brave://extensions` in Brave).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose the `extension` folder inside this one.

To uninstall, click **Remove** on the same page.

## How the folder is chosen

The first of these that names a website wins:

1. The page you were on.
2. The file's own link. Chrome uses the link before any redirect; Firefox only
   reports the final one.
3. Otherwise, `Other`.

Subdomains share the main site's folder: `www.example.com` and
`docs.example.com` both use `example.com`. The extension carries a list of
suffixes such as `co.ke` and `co.uk`, so `shop.example.co.ke` becomes
`example.co.ke` and not `co.ke`.

If the name is taken, the new file is saved as `name (1).ext`.

## Permissions and privacy

| Browser | Permission | Why |
| --- | --- | --- |
| Both | `downloads` | See new downloads and where they came from |
| Firefox | `nativeMessaging` | Talk to the local helper that moves the file |

Neither version can read pages or see your tabs. Both make no network requests
and store nothing. The Firefox helper (`firefox/mover.py`) starts for each
download and exits at once. It only moves files that sit directly in Downloads
into a subfolder there, and never overwrites.

## Test

You need Node (`sudo pacman -S nodejs`). There are no packages to install.

**Automatic.** Runs every case in a real browser, with a temporary profile and a
temporary Downloads folder:

    node test/firefox.test.mjs
    node test/chrome.test.mjs                  # finds Chromium, Chrome or Brave
    node test/chrome.test.mjs /usr/bin/brave   # or name one

**By hand, in your own browser.** Install the extension, then run:

    node test/server.mjs

Open <http://www.shop.localhost:8123>. It has one link per case and shows where
each file must appear. When finished, delete `shop.localhost`,
`other.localhost`, `cdn.localhost` and `Other/unknown.txt` from Downloads.

**Folder-name rules only**, no browser:

    node --test test/unit.test.mjs

| Case | Link on the test page | Result |
| --- | --- | --- |
| New site creates a folder | New site | `shop.localhost/first.txt` |
| Same site, same folder | Same site again | `shop.localhost/second.txt` |
| File on a CDN | File served by a CDN | `shop.localhost/cdn.txt` |
| CDN, page not known | Address pasted into a new tab | `cdn.localhost/pasted.txt` |
| Subdomains share a folder | Subdomain docs. | `shop.localhost/docs.txt` |
| Same file name | Same file name again | `shop.localhost/first (1).txt` |
| Unknown site | No identifiable site | `Other/unknown.txt` |

## Limits

Firefox:

- **The download list loses track of moved files.** Opening a file or its folder
  from Firefox's own list no longer works. Open it from your file manager.
- **PDFs that open by themselves** display, but reloading that tab fails because
  the file has moved. Another program set to open files automatically may also
  miss the file.
- **Only your normal Downloads folder is sorted.** Files you save elsewhere stay
  there. If Firefox is set to save to a different folder, nothing is sorted.
- **If the helper cannot run**, or a *file* already has the folder's name, the
  download stays in Downloads.
- **Private windows** are not sorted unless you allow the extension there in
  `about:addons`.

Chrome, Chromium and Brave:

- **Some sites hide the page you were on.** The file then goes to the link's own
  domain, which may be a CDN.
- **Save as.** If you pick a location in a save dialog, your choice wins.
- **Private windows** are not sorted unless you turn on **Allow in Incognito**.
- **Other download managers.** If another extension also renames downloads, the
  one installed last wins.
- **A file with the folder's name.** If Downloads contains a *file* called
  exactly `example.com`, downloads from that site will not save normally. Rename
  the file.

Both: hosting sites such as `github.io` count as one site, so all projects on
them share a folder.

## Files

    firefox/PKGBUILD                 builds the Arch package
    firefox/manifest.json            permissions and entry point
    firefox/background.js            reacts to finished downloads
    firefox/mover.py                 the helper that moves files
    firefox/downloads_by_site.json   tells Firefox where the helper is
    extension/                       the Chrome version
    extension/site.js                works out the site name (used by both)
    extension/suffixes.js            suffixes like co.ke (used by both)
    test/                            the tests above
    tools/update-suffixes.mjs        rebuilds suffixes.js; rarely needed

`suffixes.js` comes from the [Public Suffix List](https://publicsuffix.org/list/)
and is licensed under MPL 2.0.
