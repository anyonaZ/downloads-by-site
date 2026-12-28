import { folderFor } from "./site.js";

// Chrome fires this once per new download, before the file gets its final
// name. Files already on disk never pass through here.
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  suggest({
    // Relative to the browser's Downloads folder. Chrome creates the
    // subfolder if it is missing.
    filename: `${folderFor(item)}/${item.filename}`,
    // Same name already there: save as "name (1).ext", never overwrite.
    conflictAction: "uniquify",
  });
});
