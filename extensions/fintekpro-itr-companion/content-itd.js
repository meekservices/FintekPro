// FintekPro Easy ITR Assistant — Post-Login Content Script (Manifest V3)
// Strictly runs after the taxpayer signs in manually on eportal.incometax.gov.in.

function isVisible(el) {
  if (!el || typeof el.getBoundingClientRect !== "function") return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && window.getComputedStyle(el).display !== "none";
}

function isAuthScreen() {
  const url = String(window.location.href || "").toLowerCase();
  if (url.includes("/login") || url.includes("/register") || url.includes("/forgot-password")) {
    return true;
  }
  return Array.from(document.querySelectorAll('input[type="password"]')).some((el) => isVisible(el));
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== "FINTEKPRO_ATTACH_DIY_ITR_JSON") return;
  if (isAuthScreen()) {
    sendResponse({
      ok: false,
      message: "Sign in manually on eportal.incometax.gov.in first before attaching your JSON.",
    });
    return true;
  }
  const inputs = Array.from(document.querySelectorAll('input[type="file"]'));
  const target =
    inputs.find((inp) => String(inp.getAttribute("accept") || "").toLowerCase().includes("json")) ||
    inputs.find((inp) => isVisible(inp)) ||
    inputs[0];
  if (!target) {
    sendResponse({
      ok: false,
      message: "Open e-File → Income Tax Returns → File Income Tax Return → Mode: Offline first.",
    });
    return true;
  }
  try {
    const file = new File([String(msg.serializedJson || "")], String(msg.fileName || "ITR.json"), {
      type: "application/json",
      lastModified: Date.now(),
    });
    const dt = new DataTransfer();
    dt.items.add(file);
    target.files = dt.files;
    target.dispatchEvent(new Event("input", { bubbles: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
    sendResponse({ ok: true, fileName: file.name, size: file.size });
  } catch (err) {
    sendResponse({ ok: false, message: err instanceof Error ? err.message : "Attach failed." });
  }
  return true;
});
