import {put as saveResource, get as getResource} from "./storage.js"

let attachedTabId = null;
let attachedTabURL = null
let mode = "idle"; // "idle" | "capture" | "replay"
setMode(mode);
let transitionLock = Promise.resolve();
let currentController = null;
let webpackHashFix = false;

function stripWebpackHash(url) {
  const lastDot = url.lastIndexOf('.');
  if (lastDot === -1) return url;
  const secondLastDot = url.lastIndexOf('.', lastDot - 1);
  if (secondLastDot === -1) return url;
  const hashCandidate = url.slice(secondLastDot + 1, lastDot);

  if (/^[a-f0-9]{8,32}$/.test(hashCandidate)) {
    return url.slice(0, secondLastDot) + url.slice(lastDot);
  }

  return url;
}

function shouldSkipURL(url) {
  return url.startsWith("data:") || url.startsWith("blob:") || url.startsWith("chrome-extension:") || url.startsWith("devtools:") || url.startsWith("about:")
}

function sanitizeHeaders(headers) {
  const normalized = {};
  const invalidHeaderNames = new Set([
    "host",
    "connection",
    "content-length",
    "accept-encoding",
    "cookie2",
    "upgrade",
    "proxy-connection",
    "transfer-encoding",
    "keep-alive",
  ]);

  for (const [key, value] of Object.entries(headers || {})) {
    if (!key) continue;
    const lower = String(key).toLowerCase();
    if (invalidHeaderNames.has(lower)) continue;
    if (value == null) continue;
    normalized[lower] = String(value);
  }
  return normalized;
}

function toBase64(str) {
  const utf8Bytes = new TextEncoder().encode(str);
  let binary = "";
  const chunkSize = 0x8000; // 32k
  for (let i = 0; i < utf8Bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(
      null,
      utf8Bytes.subarray(i, i + chunkSize)
    );
  }
  return btoa(binary);
}

async function sha256Hex(str = "") {
  const bytes = new TextEncoder().encode(str);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, "0")).join("");
}

async function makeKey(url, method, postData) {
  const bodyHash = postData ? await sha256Hex(postData) : "";
  return `${method}:${url}:${bodyHash}`;
}
function makeGroup(tabURL) {
  return `${tabURL}`
}

function setIsCapture(isCapture) {
  chrome.storage.sync.set({isCapture: isCapture});
}

function newCancelScope() {
  if (currentController) currentController.abort();
  currentController = new AbortController();
  return currentController;
}

function isCancelled() {
  return currentController?.signal.aborted;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && changes.webpackHashFix) {
    webpackHashFix = changes.webpackHashFix.newValue;
  }
});
chrome.storage.sync.get("isCapture", result => {
  webpackHashFix = result.webpackHashFix === true;
});


async function withTransitionLock(fn) {
  const run = async () => {
    try {
      return await fn();
    } catch (err) {
      console.error("Transition failed:", err);
      throw err;
    }
  };

  const next = transitionLock.then(run, run);
  transitionLock = next.catch(() => {});
  return next;
}

function setMode(newMode) {
  mode = newMode;
  setIsCapture(newMode === "capture" ? true : newMode === "replay" ? false : null);
}

async function attachAndEnable(tab, enableCommand, enableParams) {
  const tabId = tab.id;
  await new Promise((resolve, reject) => {
    chrome.debugger.attach({ tabId }, "1.3", () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve();
      }
    });
  });
  attachedTabId = tabId
  attachedTabURL = tab.url;
  await safeSendCommand({ tabId }, enableCommand, enableParams);
}


function safeSendCommand(target, command, params) {
  return new Promise((resolve, reject) => {
    if (isCancelled()) return reject(new Error(`${command} skipped: cancelled`));

    const listener = () => reject(new Error(`${command} aborted`));
    try {
      currentController?.signal.addEventListener("abort", listener, { once: true });

      chrome.debugger.sendCommand(target, command, params, (result) => {
        try {
          if (chrome.runtime.lastError) {
            reject(new Error(`${command} failed: ${chrome.runtime.lastError.message}`));
          } else {
            resolve(result);
          }
        } finally {
          currentController?.signal.removeEventListener("abort", listener);
        }
      });
    } catch (err) {
      currentController?.signal.removeEventListener("abort", listener);
      reject(err);
    }
  });
}

async function startCapture(tab) {
  return withTransitionLock(async () => {
    if (!tab?.id) throw new Error("Invalid tab for capture");
    if (mode !== "idle") throw new Error("Capture requires idle mode");

    newCancelScope();

    try {
      await attachAndEnable(tab, "Network.enable", undefined);
      setMode("capture");

      if (!chrome.debugger.onEvent.hasListener(onCaptureEvent)) {
        chrome.debugger.onEvent.addListener(onCaptureEvent);
      }
      console.log("Capture started");
    } catch (err) {
      console.error("Attach/enable failed for capture:", err);
      await safeDetach();
      throw err;
    }
  });
}

function isActiveCapture() {
  return mode === "capture" && attachedTabId !== null && !isCancelled();
}

function cleanupRequestMeta(requestId) {
  if (onCaptureEvent.requestMeta) {
    onCaptureEvent.requestMeta.delete(requestId);
  }
}

async function onCaptureEvent(source, method, params) {
  if (!isActiveCapture() || !source || source.tabId !== attachedTabId) return;

  if (!onCaptureEvent.requestMeta) onCaptureEvent.requestMeta = new Map();

  if (method === "Network.requestWillBeSent") {
    const { requestId, request } = params;
    if (!requestId || !request?.url) return;
    let url = request.url;
    if(webpackHashFix) {
      url = stripWebpackHash(request.url);
    }
    onCaptureEvent.requestMeta.set(requestId, {
      url: url,
      method: request.method,
      postData: request.postData || null,
    });
    return
  }

  if (method === "Network.responseReceived") {
    const { requestId, response } = params;
    const meta = onCaptureEvent.requestMeta.get(requestId);
    if (meta && response) {
      meta.status = response.status;
      meta.headers = sanitizeHeaders(response.headers || {});
      meta.contentType = response.mimeType || meta.headers["content-type"];
      meta.fromCache = response.fromDiskCache || response.fromServiceWorker;
      onCaptureEvent.requestMeta.set(requestId, meta);
    }
    return;
  }

  if (method === "Network.loadingFinished") {
    const {requestId} = params;
    const meta = onCaptureEvent.requestMeta.get(requestId);
    if (!meta) return;
    if (meta.handled) return;
    meta.handled = true;
    if (shouldSkipURL(meta.url)) {
      cleanupRequestMeta(requestId);
      return;
    }
    try {
      if (!isActiveCapture()) {
        cleanupRequestMeta(requestId);
        return;
      }
      const result = await safeSendCommand({tabId: attachedTabId},
        "Network.getResponseBody",
        {requestId})
      if (!isActiveCapture()) {
        cleanupRequestMeta(requestId);
        return;
      }
      if (!result) {
        console.warn("No response body for:", meta.url);
        return;
      }
      const {body, base64Encoded} = result;
      const storedBody = base64Encoded ? body : toBase64(body);
      let key;
      try {
        key = await makeKey(meta.url, meta.method, meta.postData)
      } catch (error) {
        console.error("Failed to make key for resource:", meta.url, error)
        return;
      }
      try {
        await saveResource({
          key: key,
          url: meta.url,
          body: storedBody,
          contentType: meta.contentType,
          time: Date.now(),
          method: meta.method,
          postData: meta.postData,
          status: meta.status,
          headers: meta.headers,
        }, makeGroup(attachedTabURL));

      } catch (error) {
        console.error("Failed to save resource:", meta.url, error);
      } finally {
      }
    } catch(error) {
      console.error("Error handling Network.getResponseBody:", meta.url, error);
    } finally {
      cleanupRequestMeta(requestId)
    }
  }
}

async function startReplay(tab) {
  return withTransitionLock(async () => {
    if (!tab?.id) throw new Error("Invalid tab for replay");
    if (mode !== "idle") throw new Error("Replay requires idle mode");

    newCancelScope();

    try {
      await attachAndEnable(tab, "Fetch.enable", {
        patterns: [{ urlPattern: "*", requestStage: "Request" }],
      });
      setMode("replay");

      if (!chrome.debugger.onEvent.hasListener(onReplayEvent)) {
        chrome.debugger.onEvent.addListener(onReplayEvent);
      }
      console.log("Replay started");
    } catch (err) {
      console.error("Attach/enable failed for replay:", err);
      await safeDetach();
      throw err;
    }
  });
}

function isActiveReplay() {
  return mode === "replay" && attachedTabId !== null && !isCancelled();
}

async function onReplayEvent(source, method, params) {
  if (!isActiveReplay() || !source || source.tabId !== attachedTabId) return;
  if (method !== "Fetch.requestPaused") return;

  const { requestId, request } = params;

  if (shouldSkipURL(request.url)) {
    await safeSendCommand({ tabId: attachedTabId }, "Fetch.continueRequest", { requestId });
    return;
  }
  if(webpackHashFix) {
    request.url = stripWebpackHash(request.url);
  }

  const key = await makeKey(request.url, request.method, request.postData);
  try {
    let entry;
    try {
      entry = await getResource(key, attachedTabURL);
    } catch (error) {
      console.debug("Unable to fetch resource for key:", key);
    }
    if (!isActiveReplay()) return;
    if (entry?.body) {
      const headers = Object.entries(entry.headers || {}).map(([k, v]) => ({
        name: k,
        value: String(v),
      }));
      if (!headers.find((h) => h.name.toLowerCase() === "content-type")) {
        headers.push({ name: "Content-Type", value: entry.contentType });
      }

      await safeSendCommand(
        { tabId: attachedTabId },
        "Fetch.fulfillRequest",
        {
          requestId,
          responseCode: entry.status || 200,
          responseHeaders: headers,
          body: entry.body
        }
      )
    } else {
      await safeSendCommand(
        { tabId: attachedTabId },
        "Fetch.continueRequest",
        { requestId }
      );
    }
  } catch (err) {
    console.error("getResource failed:", key, err);
    await safeSendCommand({ tabId: attachedTabId }, "Fetch.continueRequest", { requestId });
  }
}

async function safeDetach() {
  if (attachedTabId === null) {
    onDetachDebugger();
    return;
  }
  const tabId = attachedTabId;

  await new Promise((resolve) => {
    try {
      chrome.debugger.detach({ tabId }, () => {
        resolve();
      });
    } catch (error) {
      console.error("Detach threw:", error);
      resolve();
    }
  });

  onDetachDebugger();
}

function detach() {
  return withTransitionLock(async () => {
    await safeDetach();
  });
}

function onDetachDebugger() {
  currentController?.abort();
  attachedTabId = null;
  attachedTabURL = null
  setMode("idle");

  if (chrome.debugger.onEvent.hasListener(onCaptureEvent)) {
    chrome.debugger.onEvent.removeListener(onCaptureEvent);
  }
  if (chrome.debugger.onEvent.hasListener(onReplayEvent)) {
    chrome.debugger.onEvent.removeListener(onReplayEvent);
  }
  if (onCaptureEvent.requestMeta) onCaptureEvent.requestMeta.clear();
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== chrome.runtime.id) return;

  chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
    if (chrome.runtime.lastError) {
      console.error("tabs.query failed:", chrome.runtime.lastError.message);
      return;
    }
    const activeTab = tabs?.[0];
    try {
      switch (message.type) {
        case "capture":
          await detach();
          await startCapture(activeTab);
          break;
        case "replay":
          await detach();
          await startReplay(activeTab);
          break;
        case "stop":
          await detach();
          break;
        default:
          console.error("Unknown message type", message);
      }
    } catch (e) {
      console.error("Message transition failed:", e);
    }
  });
});

chrome.debugger.onDetach.addListener((source, reason) => {
  onDetachDebugger();
});
onDetachDebugger();