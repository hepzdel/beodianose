// BeOdianose service worker.
// Opens the editor in a full tab when the toolbar icon is clicked, and reuses
// an existing editor tab rather than piling up duplicates.

const EDITOR_URL = chrome.runtime.getURL("editor.html");

async function openEditor() {
  const existing = await chrome.tabs.query({ url: EDITOR_URL });
  if (existing.length > 0) {
    await chrome.tabs.update(existing[0].id, { active: true });
    if (existing[0].windowId != null) {
      await chrome.windows.update(existing[0].windowId, { focused: true });
    }
    return;
  }
  await chrome.tabs.create({ url: EDITOR_URL });
}

chrome.action.onClicked.addListener(() => {
  openEditor();
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    // Land the user on the editor the first time so the tool is discoverable.
    openEditor();
  }
});
