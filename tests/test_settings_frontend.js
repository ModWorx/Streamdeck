"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const createSettingsApp = require("../web/settings.js");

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
    this.checked = false;
    this.textContent = "";
    this.hidden = false;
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

  dispatchEvent(event) {
    if (!event.preventDefault) {
      event.preventDefault = function () {
        event.defaultPrevented = true;
      };
    }
    const handlers = this.listeners[event.type] || [];
    handlers.slice().forEach(handler => handler.call(this, event));
    return !event.defaultPrevented;
  }
}

class FakeDocument extends FakeElement {
  constructor() {
    super("#document");
    this.ids = {};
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

function createXHR() {
  const requests = [];
  class FakeXHR {
    constructor() {
      this.headers = {};
      this.readyState = 0;
      this.status = 0;
      this.responseText = "";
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

function createStorage(token) {
  const values = {"streamdeck-session": token || "test-token"};
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null;
    },
    removeItem(key) {
      delete values[key];
    },
    values
  };
}

function createHarness() {
  const document = new FakeDocument();
  const ids = [
    ["settings-profile", "select"],
    ["settings-editor", "section"],
    ["settings-login", "section"],
    ["settings-login-message", "p"],
    ["settings-buttons", "div"],
    ["settings-message", "p"],
    ["settings-connection", "span"],
    ["settings-save", "button"],
    ["settings-add", "button"],
    ["settings-retry", "button"],
    ["settings-back", "a"]
  ];
  ids.forEach(([id, tag]) => document.register(id, tag));
  document.getElementById("settings-editor").setAttribute("hidden", "hidden");
  document.getElementById("settings-login").setAttribute("hidden", "hidden");
  const xhr = createXHR();
  const storage = createStorage("test-token");
  const window = {
    document,
    sessionStorage: storage,
    XMLHttpRequest: xhr.FakeXHR,
    confirm() {
      return true;
    }
  };
  const app = createSettingsApp(window, document, {requestTimeout: 100});
  return {app, window, document, xhr, storage};
}

function fixture(activeProfile) {
  const active = activeProfile || "iracing";
  const assetto = active === "assetto-corsa";
  return {
    activeProfile: active,
    profileLabel: assetto ? "Assetto Corsa" : "iRacing",
    profileEditable: true,
    profiles: [
      {id: "default", label: "Algemeen"},
      {id: "iracing", label: "iRacing"},
      {id: "assetto-corsa", label: "Assetto Corsa"}
    ],
    buttons: [
      {
        id: assetto ? "ac-pit-limiter" : "ir-pit-limiter",
        label: "Pit limiter",
        icon: "🏁",
        color: "red",
        repeat: false,
        state: null,
        keys: [assetto ? "p" : "a"],
        editable: true
      },
      {
        id: assetto ? "ac-headlights" : "ir-headlights",
        label: "Koplampen",
        icon: "💡",
        color: "amber",
        repeat: false,
        state: null,
        keys: [assetto ? "numpad7" : "l"],
        editable: true
      }
    ]
  };
}

function request(harness, method, requestPath) {
  const found = harness.xhr.requests.filter(item => item.method === method && item.path === requestPath && !item.responded);
  assert.ok(found.length > 0, `Verwacht een open request voor ${method} ${requestPath}`);
  return found[found.length - 1];
}

function startLoaded(harness, data) {
  harness.app.start();
  request(harness, "GET", "/api/settings").respond(200, data || fixture());
}

function event(type) {
  return {type, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }};
}

function findAll(element, predicate, found) {
  const result = found || [];
  if (predicate(element)) {
    result.push(element);
  }
  element.children.forEach(child => findAll(child, predicate, result));
  return result;
}

function fields(harness, name) {
  return findAll(harness.document.getElementById("settings-buttons"), element => element.attributes["data-field"] === name);
}

test("laadt gameprofielen en toon de bewerkbare hotkeys", () => {
  const harness = createHarness();
  startLoaded(harness);
  assert.equal(harness.document.getElementById("settings-editor").hidden, false);
  assert.equal(harness.document.getElementById("settings-login").hidden, true);
  assert.equal(harness.document.getElementById("settings-profile").children.length, 3);
  assert.equal(harness.document.getElementById("settings-profile").value, "iracing");
  assert.equal(harness.document.getElementById("settings-buttons").children.length, 2);
  assert.equal(fields(harness, "keys")[0].value, "a");
  assert.equal(fields(harness, "label")[0].value, "Pit limiter");
});

test("bewerkt een knop en stuurt alleen gevalideerde hotkey-velden", () => {
  const harness = createHarness();
  startLoaded(harness);
  fields(harness, "label")[0].value = "Pit limiter aangepast";
  fields(harness, "keys")[0].value = "ctrl + shift + f12";
  fields(harness, "keys")[0].dispatchEvent(event("input"));
  harness.document.getElementById("settings-save").dispatchEvent(event("click"));
  const save = request(harness, "POST", "/api/settings");
  assert.equal(fields(harness, "keys")[0].disabled, true);
  const body = JSON.parse(save.body);
  assert.equal(save.headers.Authorization, "Bearer test-token");
  assert.equal(body.profile, "iracing");
  assert.equal(body.buttons.length, 2);
  assert.equal(body.buttons[0].label, "Pit limiter aangepast");
  assert.deepEqual(body.buttons[0].keys, ["ctrl", "shift", "f12"]);
  assert.equal(Object.prototype.hasOwnProperty.call(body.buttons[0], "action"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(body.buttons[0], "editable"), false);
  const updated = fixture();
  updated.buttons[0].label = "Pit limiter aangepast";
  updated.buttons[0].keys = ["ctrl", "shift", "f12"];
  save.respond(200, {settings: updated});
  assert.equal(fields(harness, "keys")[0].disabled, false);
  assert.match(harness.document.getElementById("settings-message").textContent, /Opgeslagen/);
  assert.equal(harness.app.getData().buttons[0].label, "Pit limiter aangepast");
});

test("wisselt tussen iRacing en Assetto Corsa via het actieve profiel", () => {
  const harness = createHarness();
  startLoaded(harness);
  const select = harness.document.getElementById("settings-profile");
  select.value = "assetto-corsa";
  select.dispatchEvent(event("change"));
  const activate = request(harness, "POST", "/api/settings/active");
  assert.deepEqual(JSON.parse(activate.body), {profile: "assetto-corsa"});
  activate.respond(200, {settings: fixture("assetto-corsa")});
  assert.equal(harness.app.getData().activeProfile, "assetto-corsa");
  assert.equal(select.value, "assetto-corsa");
  assert.equal(harness.document.getElementById("settings-buttons").children[0].attributes["data-id"], "ac-pit-limiter");
});

test("voegt en verwijdert een knop in het grafische scherm", () => {
  const harness = createHarness();
  startLoaded(harness);
  harness.document.getElementById("settings-add").dispatchEvent(event("click"));
  const container = harness.document.getElementById("settings-buttons");
  assert.equal(container.children.length, 3);
  const added = container.children[2];
  assert.match(added.attributes["data-id"], /^knop-/);
  const remove = findAll(added, element => element.className === "settings-delete")[0];
  remove.dispatchEvent(event("click"));
  assert.equal(container.children.length, 2);
});

test("toont client- en servervalidatie zonder de oude gegevens te wissen", () => {
  const harness = createHarness();
  startLoaded(harness);
  const keys = fields(harness, "keys")[0];
  keys.value = "";
  harness.document.getElementById("settings-save").dispatchEvent(event("click"));
  assert.match(harness.document.getElementById("settings-message").textContent, /sneltoets/);
  assert.equal(harness.xhr.requests.filter(item => item.method === "POST").length, 0);
  keys.value = "not-a-key";
  harness.document.getElementById("settings-save").dispatchEvent(event("click"));
  const save = request(harness, "POST", "/api/settings");
  save.respond(400, {error: "Onbekende toets"});
  assert.equal(harness.document.getElementById("settings-message").textContent, "Onbekende toets");
  assert.equal(harness.document.getElementById("settings-save").disabled, false);
  assert.equal(harness.app.getData().buttons[0].keys[0], "a");
});

test("een niet-hotkey-profiel blijft zichtbaar maar alleen-lezen", () => {
  const harness = createHarness();
  const data = fixture();
  data.profileEditable = false;
  data.buttons[0].editable = false;
  delete data.buttons[0].keys;
  startLoaded(harness, data);
  assert.equal(harness.document.getElementById("settings-save").disabled, true);
  assert.equal(harness.document.getElementById("settings-add").disabled, true);
  assert.equal(harness.document.getElementById("settings-profile").disabled, false);
  assert.match(harness.document.getElementById("settings-buttons").children[0].children[1].textContent, /config.json/);
});

test("een verlopen sessie vraagt opnieuw te koppelen", () => {
  const harness = createHarness();
  harness.app.start();
  request(harness, "GET", "/api/settings").respond(401, {error: "Verlopen"});
  assert.equal(harness.document.getElementById("settings-login").hidden, false);
  assert.equal(harness.document.getElementById("settings-editor").hidden, true);
  assert.equal(harness.storage.getItem("streamdeck-session"), null);
});

test("een netwerkfout bij het laden laat een zichtbare retry zien", () => {
  const harness = createHarness();
  harness.app.start();
  request(harness, "GET", "/api/settings").networkError();
  assert.equal(harness.document.getElementById("settings-editor").hidden, false);
  assert.equal(harness.document.getElementById("settings-retry").hidden, false);
  assert.match(harness.document.getElementById("settings-message").textContent, /niet bereikbaar/);
  harness.document.getElementById("settings-retry").dispatchEvent(event("click"));
  request(harness, "GET", "/api/settings").respond(200, fixture());
  assert.equal(harness.app.getData().activeProfile, "iracing");
  assert.equal(harness.document.getElementById("settings-retry").hidden, true);
});

test("settings-frontend blijft ES5 en gebruikt geen fetch", () => {
  const source = fs.readFileSync(path.join(__dirname, "../web/settings.js"), "utf8");
  assert.doesNotMatch(source, /=>|`|\basync\s+|\bawait\s+|\bconst\s+|\blet\s+|\bfetch\s*\(|replaceChildren|\.append\s*\(/);
});
