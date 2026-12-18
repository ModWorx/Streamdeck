"use strict";

const pairView = document.querySelector("#pair-view");
const deckView = document.querySelector("#deck-view");
const pairForm = document.querySelector("#pair-form");
const pairCode = document.querySelector("#pair-code");
const pairError = document.querySelector("#pair-error");
const buttonsElement = document.querySelector("#buttons");
const actionMessage = document.querySelector("#action-message");
const connectionStatus = document.querySelector("#connection-status");
const lockButton = document.querySelector("#lock-button");
const fullscreenButton = document.querySelector("#fullscreen-button");
const tokenKey = "streamdeck-session";
let token = sessionStorage.getItem(tokenKey) || "";
let wakeLock = null;
let pending = false;

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (options.body) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(path, { ...options, headers });
  const data = await response.json();
  if (response.status === 401 && path !== "/api/pair") {
    clearSession();
    showPairing("De sessie is verlopen. Koppel opnieuw.");
    throw new Error("Sessie verlopen");
  }
  if (!response.ok) {
    throw new Error(data.error || "Er ging iets mis.");
  }
  return data;
}

function showPairing(message = "") {
  deckView.hidden = true;
  pairView.hidden = false;
  pairError.textContent = message;
  pairError.hidden = !message;
  pairCode.value = "";
  pairCode.focus();
}

function showDeck() {
  pairView.hidden = true;
  deckView.hidden = false;
  pairError.hidden = true;
}

function clearSession() {
  token = "";
  sessionStorage.removeItem(tokenKey);
  buttonsElement.replaceChildren();
}

async function loadButtons() {
  const data = await api("/api/config");
  const fragment = document.createDocumentFragment();
  for (const button of data.buttons) {
    const element = document.createElement("button");
    element.type = "button";
    element.className = "deck-button";
    element.dataset.color = button.color;
    element.dataset.id = button.id;
    element.setAttribute("aria-label", button.label);
    const icon = document.createElement("span");
    icon.className = "button-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = button.icon;
    const label = document.createElement("span");
    label.className = "button-label";
    label.textContent = button.label;
    element.append(icon, label);
    element.addEventListener("click", () => runAction(button, element));
    fragment.append(element);
  }
  buttonsElement.replaceChildren(fragment);
  connectionStatus.textContent = "Online";
  connectionStatus.classList.remove("offline");
  showDeck();
  requestWakeLock();
}

async function runAction(button, element) {
  if (pending) {
    return;
  }
  pending = true;
  element.disabled = true;
  element.classList.add("pressed");
  actionMessage.textContent = `${button.label}…`;
  if (navigator.vibrate) {
    navigator.vibrate(20);
  }
  try {
    await api(`/api/actions/${encodeURIComponent(button.id)}`, { method: "POST" });
    actionMessage.textContent = `${button.label} uitgevoerd.`;
  } catch (error) {
    actionMessage.textContent = error.message;
    connectionStatus.textContent = "Controleer de verbinding";
    connectionStatus.classList.add("offline");
  } finally {
    pending = false;
    element.disabled = false;
    element.classList.remove("pressed");
  }
}

async function requestWakeLock() {
  if (!("wakeLock" in navigator) || document.visibilityState !== "visible") {
    return;
  }
  try {
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.addEventListener("release", () => {
      wakeLock = null;
    });
  } catch {
    wakeLock = null;
  }
}

pairForm.addEventListener("submit", async event => {
  event.preventDefault();
  pairError.hidden = true;
  const submitButton = pairForm.querySelector("button[type='submit']");
  submitButton.disabled = true;
  try {
    const data = await api("/api/pair", {
      method: "POST",
      body: JSON.stringify({ code: pairCode.value.trim() })
    });
    token = data.token;
    sessionStorage.setItem(tokenKey, token);
    await loadButtons();
  } catch (error) {
    pairError.textContent = error.message;
    pairError.hidden = false;
    pairCode.select();
  } finally {
    submitButton.disabled = false;
  }
});

lockButton.addEventListener("click", async () => {
  try {
    await api("/api/logout", { method: "POST" });
  } catch {
  } finally {
    clearSession();
    if (wakeLock) {
      wakeLock.release();
    }
    showPairing();
  }
});

fullscreenButton.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.documentElement.requestFullscreen();
    }
  } catch {
    actionMessage.textContent = "Volledig scherm wordt niet door deze browser ondersteund.";
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && !deckView.hidden) {
    requestWakeLock();
  }
});

if (token) {
  loadButtons().catch(error => {
    if (token) {
      showPairing(error.message);
    }
  });
} else {
  showPairing();
}
