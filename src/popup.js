import {groupExists} from "./storage.js"

let canReplay = false;
let canCapture = false;
let isCapture = null;

const capture = document.getElementById('capture');
const replay = document.getElementById('replay')
const stop = document.getElementById('stop')
const webpackHashFix = document.getElementById('webpackHashFix');
const options = document.getElementById('options');

capture.disabled = true;
replay.disabled = true;
stop.disabled = true;

function isValidURL(url) {
  return url.startsWith("http");
}

chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
  const tab = tabs[0];
  groupExists(tab.url)
    .then(result => {
      canReplay = result;
      updateButtons();
    });
  canCapture = isValidURL(tab.url);
  updateButtons();
});


function requestAction(action) {
  try {
    chrome.runtime.sendMessage({ type: action });
  } catch(error) {
    console.error("Unable to send action message:", action)
  }
}
function setSync(key, value) {
  try {
    chrome.storage.sync.set({[key]: value});
  } catch (error) {
    console.error("Unable to set sync for key, value:", key, value, error)
  }
}

capture.addEventListener('click', () => {
  requestAction('capture')
});

replay.addEventListener('click', () => {
  requestAction('replay')
});

stop.addEventListener('click', () => {
  requestAction('stop')
});

webpackHashFix.addEventListener('change', (event) => {
  setSync("webpackHashFix", event.target.checked);
});

options.addEventListener('click', () => {
  chrome.tabs.create({url: chrome.runtime.getURL("options.html")});
});

function updateButtons() {
  if(isCapture !== null) {
    capture.disabled = true;
    replay.disabled = true;
    stop.disabled = false;
  } else {
    capture.disabled = !canCapture;
    replay.disabled = !canReplay;
    stop.disabled = true;
  }
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && changes.isCapture) {
    isCapture = changes.isCapture.newValue;
    updateButtons();
  }
});
chrome.storage.sync.get("isCapture", result => {
  isCapture = result.isCapture
  updateButtons();
});

chrome.storage.sync.get("webpackHashFix", result => {
  webpackHashFix.checked = result.webpackHashFix;
});
