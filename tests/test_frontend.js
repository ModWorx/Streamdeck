"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const createApp = require("../web/app.js");

class FakeElement {
  constructor(tagName, id) {
    this.tagName = tagName.toUpperCase();
    this.id = id || "";
    this.className = "";
    this.style = {};
    this.attributes = {};
    this.children = [];
    this.parentNode = null;
    this.listeners = {};
    this.disabled = false;
    this.value = "";
    this.textContent = "";
    this.hidden = false;
    this.focused = false;
    this.selected = false;
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
    if (name === "hidden") {
      this.hidden = true;
    }
  }

  removeAttribute(name) {
    delete this.attributes[name];
    if (name === "hidden") {
      this.hidden = false;
    }
  }

  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
  }

  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index !== -1) {
      this.children.splice(index, 1);
      child.parentNode = null;
    }
    return child;
  }

  get firstChild() {
    return this.children.length ? this.children[0] : null;
  }

  addEventListener(type, handler) {
    if (!this.listeners[type]) {
      this.listeners[type] = [];
    }
    this.listeners[type].push(handler);
  }

  removeEventListener(type, handler) {
    const handlers = this.listeners[type] || [];
    this.listeners[type] = handlers.filter(candidate => candidate !== handler);
  }

  dispatchEvent(event) {
    if (!event.target) {
      event.target = this;
    }
    event.currentTarget = this;
    if (!event.preventDefault) {
      event.preventDefault = function () {
        event.defaultPrevented = true;
      };
    }
    const handlers = this.listeners[event.type] || [];
    handlers.slice().forEach(handler => handler.call(this, event));
    return !event.defaultPrevented;
  }

  getElementsByTagName(tagName) {
    const expected = tagName.toUpperCase();
    const found = [];
    function visit(element) {
      element.children.forEach(child => {
        if (child.tagName === expected) {
          found.push(child);
        }
        visit(child);
      });
    }
    visit(this);
    return found;
  }

  focus() {
    this.focused = true;
  }

  select() {
    this.selected = true;
  }
}

class FakeDocument extends FakeElement {
  constructor() {
    super("#document");
    this.ids = {};
    this.visibilityState = "visible";
    this.hidden = false;
    this.fullscreenElement = null;
    this.documentElement = new FakeElement("html");
    this.documentElement.requestFullscreen = function () {};
    this.exitFullscreen = function () {};
  }

  register(id, tagName) {
    const element = new FakeElement(tagName || "div", id);
    this.ids[id] = element;
    this.appendChild(element);
    return element;
  }

  getElementById(id) {
    return this.ids[id] || null;
  }

  createElement(tagName) {
    return new FakeElement(tagName);
  }
}

function createTimers() {
  let now = 0;
  let nextId = 1;
  let tasks = [];

  function add(callback, delay, interval) {
    const id = nextId++;
    tasks.push({id, callback, time: now + Math.max(0, Number(delay) || 0), interval: interval ? Math.max(1, Number(delay) || 1) : null, cancelled: false});
    return id;
  }

  function clear(id) {
    tasks.forEach(task => {
      if (task.id === id) {
        task.cancelled = true;
      }
    });
    tasks = tasks.filter(task => task.id !== id);
  }

  function tick(milliseconds) {
    const target = now + milliseconds;
    while (true) {
      const due = tasks.filter(task => !task.cancelled && task.time <= target).sort((a, b) => a.time - b.time || a.id - b.id)[0];
      if (!due) {
        break;
      }
      now = due.time;
      if (due.interval) {
        due.time += due.interval;
      } else {
        tasks = tasks.filter(task => task.id !== due.id);
      }
      due.callback();
    }
    now = target;
  }

  return {
    setTimeout: (callback, delay) => add(callback, delay, false),
    clearTimeout: clear,
    setInterval: (callback, delay) => add(callback, delay, true),
    clearInterval: clear,
    tick,
    pending: () => tasks.filter(task => !task.cancelled).length
  };
}

function createXHR() {
  const requests = [];
  class FakeXHR {
    constructor() {
      this.headers = {};
      this.readyState = 0;
      this.status = 0;
      this.responseText = "";
      this.sent = false;
      this.responded = false;
      requests.push(this);
    }

    open(method, requestPath) {
      this.method = method;
      this.path = requestPath;
      this.readyState = 1;
    }

    setRequestHeader(name, value) {
      this.headers[name] = value;
    }

    send(body) {
      this.body = body;
      this.sent = true;
    }

    respond(status, data) {
      this.status = status;
      this.responseText = typeof data === "string" ? data : JSON.stringify(data);
      this.readyState = 4;
      this.responded = true;
      if (this.onreadystatechange) {
        this.onreadystatechange();
      }
    }

    networkError() {
      this.status = 0;
      this.readyState = 4;
      this.responded = true;
      if (this.onerror) {
        this.onerror();
      }
    }
  }
  return {FakeXHR, requests};
}

function createStorage(initial) {
  const values = Object.assign({}, initial || {});
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null;
    },
    setItem(key, value) {
      values[key] = String(value);
    },
    removeItem(key) {
      delete values[key];
    },
    values
  };
}

function createHarness(options, storedToken) {
  const document = new FakeDocument();
  const ids = [
    ["pair-view", "section"],
    ["deck-view", "section"],
    ["pair-form", "form"],
    ["pair-code", "input"],
    ["pair-error", "p"],
    ["pair-submit", "button"],
    ["buttons", "div"],
    ["action-message", "p"],
    ["connection-status", "span"],
    ["lock-button", "button"],
    ["fullscreen-button", "button"]
  ];
  ids.forEach(([id, tag]) => document.register(id, tag));
  document.getElementById("pair-form").appendChild(document.getElementById("pair-code"));
  document.getElementById("pair-form").appendChild(document.getElementById("pair-submit"));
  document.getElementById("deck-view").setAttribute("hidden", "hidden");
  document.getElementById("pair-error").setAttribute("hidden", "hidden");

  const timers = createTimers();
  const xhr = createXHR();
  const storage = createStorage(storedToken ? {"streamdeck-session": storedToken} : {});
  const window = {
    document,
    sessionStorage: storage,
    navigator: {vibrate() {}},
    XMLHttpRequest: xhr.FakeXHR,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    setInterval: timers.setInterval,
    clearInterval: timers.clearInterval,
    listeners: {},
    addEventListener(type, handler) {
      if (!this.listeners[type]) {
        this.listeners[type] = [];
      }
      this.listeners[type].push(handler);
    },
    removeEventListener(type, handler) {
      const handlers = this.listeners[type] || [];
      this.listeners[type] = handlers.filter(candidate => candidate !== handler);
    },
    dispatchEvent(event) {
      (this.listeners[event.type] || []).slice().forEach(handler => handler.call(this, event));
    }
  };
  const settings = Object.assign({
    reconnectBaseDelay: 10,
    reconnectMaxDelay: 40,
    stateInterval: 1000,
    holdDelay: 20,
    repeatInterval: 5,
    requestTimeout: 100
  }, options || {});
  const app = createApp(window, document, settings);
  return {app, window, document, timers, xhr, storage};
}

const buttons = [
  {id: "volume-mute", label: "Geluid dempen", icon: "🔇", color: "red", repeat: false, state: "volumeMuted"},
  {id: "volume-down", label: "Volume omlaag", icon: "🔉", color: "blue", repeat: true, state: null},
  {id: "media", label: "Media", icon: "⏯️", color: "amber", repeat: false, state: null}
];

function request(harness, method, requestPath) {
  const found = harness.xhr.requests.filter(item => item.method === method && item.path === requestPath && !item.responded);
  assert.ok(found.length > 0, `Verwacht een open request voor ${method} ${requestPath}`);
  return found[found.length - 1];
}

function respond(harness, method, requestPath, status, data) {
  const item = request(harness, method, requestPath);
  item.respond(status, data);
  return item;
}

function startPaired(harness, configButtons) {
  harness.app.start();
  const pairForm = harness.document.getElementById("pair-form");
  harness.document.getElementById("pair-code").value = "123456";
  pairForm.dispatchEvent({type: "submit"});
  const pairRequest = request(harness, "POST", "/api/pair");
  assert.equal(pairRequest.body, JSON.stringify({code: "123456"}));
  pairRequest.respond(200, {token: "token-1", expiresIn: 43200});
  const configRequest = request(harness, "GET", "/api/config");
  assert.equal(configRequest.headers.Authorization, "Bearer token-1");
  configRequest.respond(200, {buttons: configButtons || buttons});
  return harness.document.getElementById("buttons").children;
}

function event(type, properties) {
  return Object.assign({type, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }}, properties || {});
}

test("pairing laadt knoppen en toont echte volumestatus", () => {
  const harness = createHarness();
  const elements = startPaired(harness);
  assert.equal(elements.length, 3);
  assert.equal(harness.document.getElementById("deck-view").hidden, false);
  assert.equal(harness.document.getElementById("pair-view").hidden, true);
  const stateRequest = request(harness, "GET", "/api/state");
  stateRequest.respond(200, {volumeMuted: true});
  assert.equal(elements[0].getAttribute("aria-pressed"), "true");
  assert.match(elements[0].className, /is-muted/);
  assert.equal(elements[0].children[2].textContent, "Gedempt");
  harness.app.refreshState();
  respond(harness, "GET", "/api/state", 200, {volumeMuted: false});
  assert.equal(elements[0].getAttribute("aria-pressed"), "false");
  assert.doesNotMatch(elements[0].className, /is-muted/);
  assert.equal(elements[0].children[2].textContent, "Geluid aan");
});

test("alle knoppen zijn geblokkeerd tijdens een actie", () => {
  const harness = createHarness();
  const elements = startPaired(harness, buttons.map(button => Object.assign({}, button, {state: null})));
  elements[2].dispatchEvent(event("click", {detail: 1}));
  const action = request(harness, "POST", "/api/actions/media");
  elements.forEach(element => assert.equal(element.disabled, true));
  action.respond(200, {ok: true, id: "media"});
  elements.forEach(element => assert.equal(element.disabled, false));
  assert.equal(harness.document.getElementById("action-message").textContent, "Media uitgevoerd.");
});

test("netwerkverlies behoudt de sessie en reconnect automatische", () => {
  const harness = createHarness({}, "old-token");
  harness.app.start();
  const initial = request(harness, "GET", "/api/config");
  initial.networkError();
  assert.equal(harness.document.getElementById("deck-view").hidden, false);
  assert.equal(harness.document.getElementById("pair-view").hidden, true);
  assert.equal(harness.storage.getItem("streamdeck-session"), "old-token");
  assert.match(harness.document.getElementById("connection-status").textContent, /Offline/);
  harness.timers.tick(10);
  respond(harness, "GET", "/api/health", 200, {status: "ok"});
  respond(harness, "GET", "/api/config", 200, {buttons: buttons.map(button => Object.assign({}, button, {state: null}))});
  assert.equal(harness.document.getElementById("connection-status").textContent, "Online");
  assert.equal(harness.document.getElementById("buttons").children.length, 3);
});

test("401 wist de sessie en toont opnieuw pairing", () => {
  const harness = createHarness({}, "expired-token");
  harness.app.start();
  respond(harness, "GET", "/api/config", 401, {error: "Verlopen"});
  assert.equal(harness.document.getElementById("pair-view").hidden, false);
  assert.equal(harness.document.getElementById("deck-view").hidden, true);
  assert.equal(harness.storage.getItem("streamdeck-session"), null);
  assert.match(harness.document.getElementById("pair-error").textContent, /opnieuw/i);
});

test("ingedrukt halten herhaalt een volume-actie en stoppen doet stoppen", () => {
  const harness = createHarness();
  const elements = startPaired(harness, buttons.map(button => Object.assign({}, button, {state: null})));
  const volume = elements[1];
  volume.dispatchEvent(event("mousedown", {button: 0}));
  const first = request(harness, "POST", "/api/actions/volume-down");
  first.respond(200, {ok: true});
  harness.timers.tick(20);
  harness.timers.tick(5);
  const second = request(harness, "POST", "/api/actions/volume-down");
  second.respond(200, {ok: true});
  harness.timers.tick(5);
  const third = request(harness, "POST", "/api/actions/volume-down");
  third.respond(200, {ok: true});
  harness.document.dispatchEvent(event("mouseup"));
  const count = harness.xhr.requests.filter(item => item.path === "/api/actions/volume-down").length;
  harness.timers.tick(100);
  assert.equal(harness.xhr.requests.filter(item => item.path === "/api/actions/volume-down").length, count);
  volume.dispatchEvent(event("click", {detail: 1}));
  assert.equal(harness.xhr.requests.filter(item => item.path === "/api/actions/volume-down").length, count);
});

test("offline en reconnect blokkeren alle knoppen en acties", () => {
  const harness = createHarness();
  const elements = startPaired(harness, buttons.map(button => Object.assign({}, button, {state: null})));
  const actionCount = () => harness.xhr.requests.filter(item => item.path.indexOf("/api/actions/") === 0).length;
  const before = actionCount();

  harness.window.dispatchEvent({type: "offline"});
  elements.forEach(element => assert.equal(element.disabled, true));
  elements[2].dispatchEvent(event("click", {detail: 1}));
  assert.equal(actionCount(), before);

  harness.timers.tick(10);
  const health = request(harness, "GET", "/api/health");
  elements.forEach(element => assert.equal(element.disabled, true));
  elements[2].dispatchEvent(event("click", {detail: 1}));
  assert.equal(actionCount(), before);
  health.respond(200, {status: "ok"});

  const config = request(harness, "GET", "/api/config");
  elements.forEach(element => assert.equal(element.disabled, true));
  elements[2].dispatchEvent(event("click", {detail: 1}));
  assert.equal(actionCount(), before);
  config.respond(200, {buttons: buttons.map(button => Object.assign({}, button, {state: null}))});
  harness.document.getElementById("buttons").children.forEach(element => assert.equal(element.disabled, false));
});

test("hold-release geblokkeerde knoppen pas vrij na de openstaande actie", () => {
  const harness = createHarness();
  const elements = startPaired(harness, buttons.map(button => Object.assign({}, button, {state: null})));
  const volume = elements[1];

  volume.dispatchEvent(event("mousedown", {button: 0}));
  const first = request(harness, "POST", "/api/actions/volume-down");
  assert.equal(volume.disabled, false);
  assert.equal(elements[0].disabled, true);
  assert.equal(elements[2].disabled, true);
  harness.document.dispatchEvent(event("mouseup"));
  elements.forEach(element => assert.equal(element.disabled, true));
  first.respond(200, {ok: true});
  elements.forEach(element => assert.equal(element.disabled, false));

  volume.dispatchEvent(event("mousedown", {button: 0}));
  const second = request(harness, "POST", "/api/actions/volume-down");
  second.respond(200, {ok: true});
  assert.equal(volume.disabled, false);
  assert.equal(elements[0].disabled, true);
  assert.equal(elements[2].disabled, true);
  const countDuringHold = harness.xhr.requests.filter(item => item.path.indexOf("/api/actions/") === 0).length;
  elements[2].dispatchEvent(event("click", {detail: 1}));
  assert.equal(harness.xhr.requests.filter(item => item.path.indexOf("/api/actions/") === 0).length, countDuringHold);
  harness.document.dispatchEvent(event("mouseup"));
  elements.forEach(element => assert.equal(element.disabled, false));
});

test("offline stoppen ook een actieve hold en haar herhaaltimer", () => {
  const harness = createHarness();
  const elements = startPaired(harness, buttons.map(button => Object.assign({}, button, {state: null})));
  const volume = elements[1];
  volume.dispatchEvent(event("mousedown", {button: 0}));
  request(harness, "POST", "/api/actions/volume-down").respond(200, {ok: true});
  harness.timers.tick(20);
  const count = harness.xhr.requests.filter(item => item.path === "/api/actions/volume-down").length;

  harness.window.dispatchEvent({type: "offline"});
  harness.timers.tick(100);
  assert.equal(harness.xhr.requests.filter(item => item.path === "/api/actions/volume-down").length, count);
  elements.forEach(element => assert.equal(element.disabled, true));
});

test("een late actie-response na vergrendelen kan de nieuwe pairingstatus niet overschrijven", () => {
  const harness = createHarness();
  const elements = startPaired(harness, buttons.map(button => Object.assign({}, button, {state: null})));
  elements[2].dispatchEvent(event("click", {detail: 1}));
  const action = request(harness, "POST", "/api/actions/media");
  harness.document.getElementById("lock-button").dispatchEvent(event("click"));
  const logout = request(harness, "POST", "/api/logout");

  action.respond(200, {ok: true});
  assert.equal(harness.document.getElementById("pair-view").hidden, true);
  logout.respond(200, {ok: true});
  assert.equal(harness.document.getElementById("pair-view").hidden, false);
  assert.equal(harness.document.getElementById("deck-view").hidden, true);
  assert.equal(harness.storage.getItem("streamdeck-session"), null);
  assert.equal(harness.document.getElementById("buttons").children.length, 0);
  assert.equal(harness.document.getElementById("connection-status").textContent, "Niet verbonden");
});

test("een 401 bij een actie wist de sessie en maakt knoppen onbruikbaar", () => {
  const harness = createHarness();
  const elements = startPaired(harness, buttons.map(button => Object.assign({}, button, {state: null})));
  elements[2].dispatchEvent(event("click", {detail: 1}));
  respond(harness, "POST", "/api/actions/media", 401, {error: "Verlopen"});
  assert.equal(harness.document.getElementById("pair-view").hidden, false);
  assert.equal(harness.document.getElementById("buttons").children.length, 0);
  assert.equal(harness.storage.getItem("streamdeck-session"), null);
});

test("stop verwijdert globale listeners en voorkomt een stille herstart", () => {
  const harness = createHarness();
  harness.app.start();
  harness.app.stop();
  const requestCount = harness.xhr.requests.length;
  const pairForm = harness.document.getElementById("pair-form");
  harness.document.getElementById("pair-code").value = "123456";
  pairForm.dispatchEvent(event("submit"));
  harness.window.dispatchEvent({type: "offline"});
  harness.document.dispatchEvent(event("mouseup"));
  harness.app.start();
  pairForm.dispatchEvent(event("submit"));
  assert.equal(harness.xhr.requests.length, requestCount);
});

test("pageshow ververst het deck na een profielwissel", () => {
  const harness = createHarness();
  startPaired(harness, buttons.map(button => Object.assign({}, button, {state: null})));
  harness.window.dispatchEvent({type: "pageshow"});
  const config = request(harness, "GET", "/api/config");
  config.respond(200, {buttons: [{id: "ir-pit-limiter", label: "Pit limiter", icon: "🏁", color: "red", repeat: false, state: null}]});
  const refreshed = harness.document.getElementById("buttons").children;
  assert.equal(refreshed.length, 1);
  assert.equal(refreshed[0].getAttribute("data-id"), "ir-pit-limiter");
});

test("frontend vermijdt moderne syntax en browser-API's voor oudere Android", () => {
  const source = fs.readFileSync(path.join(__dirname, "../web/app.js"), "utf8");
  assert.doesNotMatch(source, /=>|`|\basync\s+|\bawait\s+|\bconst\s+|\blet\s+|\bfetch\s*\(|replaceChildren|\.append\s*\(/);
});
