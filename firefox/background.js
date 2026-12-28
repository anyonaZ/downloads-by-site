import { folderFor } from "./site.js";

// Firefox does not let an extension choose a download's folder, so wait until
// the file is complete and ask the local helper (mover.py) to move it.
browser.downloads.onChanged.addListener(async ({ id, state }) => {
  if (state?.current !== "complete") return;
  const [item] = await browser.downloads.search({ id });
  if (!item) return;

  try {
    const reply = await browser.runtime.sendNativeMessage("downloads_by_site", {
      path: item.filename,
      folder: folderFor(item),
    });
    if (reply.error) console.error(`Left in place: ${item.filename}: ${reply.error}`);
  } catch (error) {
    // Helper missing or crashed. The file is still safe in Downloads.
    console.error(`Could not run the helper: ${error.message}`);
  }
});
