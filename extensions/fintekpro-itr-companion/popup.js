// FintekPro Easy ITR Assistant — Popup Script (Manifest V3)
const fileEl = document.getElementById("jsonFile");
const statusEl = document.getElementById("status");

function setStatus(msg, isError = false) {
  statusEl.style.color = isError ? "#fca5a5" : "#a7f3d0";
  statusEl.textContent = msg;
}

document.getElementById("attachBtn").addEventListener("click", async () => {
  const file = fileEl.files?.[0];
  if (!file) {
    setStatus("Choose your downloaded FintekPro ITR .json file first.", true);
    return;
  }
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || !parsed.ITR) {
      setStatus("Selected file does not look like a valid CBDT ITR JSON.", true);
      return;
    }
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url?.includes("eportal.incometax.gov.in")) {
      setStatus("Open eportal.incometax.gov.in in the active Chrome tab first.", true);
      return;
    }
    const res = await chrome.tabs.sendMessage(tab.id, {
      type: "FINTEKPRO_ATTACH_DIY_ITR_JSON",
      serializedJson: text,
      fileName: file.name,
    });
    if (!res?.ok) {
      setStatus(res?.message || "Could not attach file on this page.", true);
      return;
    }
    setStatus(`Attached ${res.fileName} (${res.size} bytes)! Review & click Proceed to e-Verify on the portal.`);
  } catch (err) {
    setStatus(`Error: ${err.message}`, true);
  }
});
