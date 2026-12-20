(function (root) {
  "use strict";

  function createApp(window, document, options) {
    options = options || {};

    function option(name, fallback) {
      return typeof options[name] === "number" ? options[name] : fallback;
    }

    var reconnectBaseDelay = option("reconnectBaseDelay", 1000);
    var reconnectMaxDelay = option("reconnectMaxDelay", 15000);
    var stateInterval = option("stateInterval", 5000);
    var holdDelay = option("holdDelay", 450);
    var repeatInterval = option("repeatInterval", 180);
    var requestTimeout = option("requestTimeout", 8000);
    var pairView = document.getElementById("pair-view");
    var deckView = document.getElementById("deck-view");
    var pairForm = document.getElementById("pair-form");
    var pairCode = document.getElementById("pair-code");
    var pairError = document.getElementById("pair-error");
    var pairSubmit = document.getElementById("pair-submit") || pairForm.getElementsByTagName("button")[0];
    var buttonsElement = document.getElementById("buttons");
    var actionMessage = document.getElementById("action-message");
    var connectionStatus = document.getElementById("connection-status");
    var lockButton = document.getElementById("lock-button");
    var fullscreenButton = document.getElementById("fullscreen-button");
    var tokenKey = "streamdeck-session";
    var token = readStorage(tokenKey);
    var wakeLock = null;
    var pending = false;
    var connecting = false;
    var probeInFlight = false;
    var connected = false;
    var manuallyLocked = false;
    var started = false;
    var destroyed = false;
    var globalListeners = [];
    var sessionVersion = 0;
    var buttonRecords = [];
    var activeHold = null;
    var reconnectTimer = null;
    var reconnectDelay = reconnectBaseDelay;
    var stateTimer = null;
    var stateInFlight = false;
    var stateRequestId = 0;

    function now() {
      return new Date().getTime();
    }

    function setText(element, value) {
      if (typeof element.textContent !== "undefined") {
        element.textContent = value;
      } else {
        element.innerText = value;
      }
    }

    function setHidden(element, hidden) {
      if (hidden) {
        element.setAttribute("hidden", "hidden");
        element.style.display = "none";
      } else {
        element.removeAttribute("hidden");
        element.style.display = "";
      }
    }

    function hasClass(element, name) {
      return (" " + element.className + " ").indexOf(" " + name + " ") !== -1;
    }

    function addClass(element, name) {
      if (!hasClass(element, name)) {
        element.className = (element.className + " " + name).replace(/^\s+|\s+$/g, "");
      }
    }

    function removeClass(element, name) {
      var classes = element.className.split(/\s+/);
      var kept = [];
      for (var i = 0; i < classes.length; i += 1) {
        if (classes[i] && classes[i] !== name) {
          kept.push(classes[i]);
        }
      }
      element.className = kept.join(" ");
    }

    function on(target, type, handler) {
      if (target.addEventListener) {
        target.addEventListener(type, handler, false);
      } else if (target.attachEvent) {
        target.attachEvent("on" + type, handler);
      }
    }

    function off(target, type, handler) {
      if (target.removeEventListener) {
        target.removeEventListener(type, handler, false);
      } else if (target.detachEvent) {
        target.detachEvent("on" + type, handler);
      }
    }

    function listen(target, type, handler) {
      on(target, type, handler);
      globalListeners.push({target: target, type: type, handler: handler});
    }

    function preventDefault(event) {
      if (event && event.preventDefault) {
        event.preventDefault();
      } else if (event) {
        event.returnValue = false;
      }
    }

    function readStorage(key) {
      try {
        return window.sessionStorage.getItem(key) || "";
      } catch (error) {
        return "";
      }
    }

    function writeStorage(key, value) {
      try {
        window.sessionStorage.setItem(key, value);
      } catch (error) {
      }
    }

    function removeStorage(key) {
      try {
        window.sessionStorage.removeItem(key);
      } catch (error) {
      }
    }

    function makeError(message, network, status) {
      var error = new Error(message);
      error.network = !!network;
      error.status = status || 0;
      return error;
    }

    function request(method, path, body, callback) {
      var xhr;
      var version = sessionVersion;
      var completed = false;
      callback = callback || function () {};

      function finish(error, data, status) {
        if (completed) {
          return;
        }
        completed = true;
        callback(error, data, status || 0, version !== sessionVersion);
      }

      try {
        xhr = new window.XMLHttpRequest();
        xhr.onreadystatechange = function () {
          if (xhr.readyState !== 4) {
            return;
          }
          var data = null;
          var parseFailed = false;
          if (xhr.responseText) {
            try {
              data = JSON.parse(xhr.responseText);
            } catch (error) {
              parseFailed = true;
            }
          }
          if (xhr.status === 0) {
            finish(makeError("De pc is niet bereikbaar.", true, 0), null, 0);
            return;
          }
          if (xhr.status < 200 || xhr.status >= 300) {
            var message = data && data.error ? data.error : "De pc gaf een fout (" + xhr.status + ").";
            finish(makeError(message, false, xhr.status), data, xhr.status);
            return;
          }
          if (parseFailed) {
            finish(makeError("De pc gaf een ongeldig antwoord.", false, xhr.status), null, xhr.status);
            return;
          }
          finish(null, data || {}, xhr.status);
        };
        xhr.onerror = function () {
          finish(makeError("De pc is niet bereikbaar.", true, 0), null, 0);
        };
        xhr.ontimeout = function () {
          finish(makeError("De pc reageerde niet op tijd.", true, 0), null, 0);
        };
        xhr.onabort = function () {
          finish(makeError("De verbinding is afgebroken.", true, 0), null, 0);
        };
        xhr.open(method, path, true);
        xhr.setRequestHeader("Accept", "application/json");
        if (token) {
          xhr.setRequestHeader("Authorization", "Bearer " + token);
        }
        if (body !== null && typeof body !== "undefined") {
          xhr.setRequestHeader("Content-Type", "application/json");
        }
        try {
          xhr.timeout = requestTimeout;
        } catch (error) {
        }
        xhr.send(body === null || typeof body === "undefined" ? null : body);
      } catch (error) {
        finish(makeError("De verbinding kon niet worden geopend.", true, 0), null, 0);
      }
    }

    function setConnectionStatus(text, offline) {
      setText(connectionStatus, text);
      if (offline) {
        addClass(connectionStatus, "offline");
      } else {
        removeClass(connectionStatus, "offline");
      }
    }

    function updateButtonAvailability() {
      var blocked = pending || connecting || probeInFlight || !connected || manuallyLocked || activeHold !== null;
      for (var i = 0; i < buttonRecords.length; i += 1) {
        var record = buttonRecords[i];
        var held = activeHold === record;
        record.element.disabled = blocked && !held;
        record.element.setAttribute("aria-disabled", blocked ? "true" : "false");
        if (blocked && !held) {
          addClass(record.element, "is-disabled");
        } else {
          removeClass(record.element, "is-disabled");
        }
      }
    }

    function clearContainer(element) {
      while (element.firstChild) {
        element.removeChild(element.firstChild);
      }
    }

    function releaseWakeLock() {
      if (wakeLock && typeof wakeLock.release === "function") {
        try {
          wakeLock.release();
        } catch (error) {
        }
      }
      wakeLock = null;
    }

    function cancelReconnect() {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    }

    function stopStatePolling() {
      if (stateTimer !== null) {
        window.clearInterval(stateTimer);
        stateTimer = null;
      }
      stateRequestId += 1;
      stateInFlight = false;
    }

    function stopHold() {
      var record = activeHold;
      if (!record) {
        updateButtonAvailability();
        return;
      }
      activeHold = null;
      record.holding = false;
      if (record.holdTimer !== null) {
        window.clearTimeout(record.holdTimer);
        record.holdTimer = null;
      }
      if (record.repeatTimer !== null) {
        window.clearInterval(record.repeatTimer);
        record.repeatTimer = null;
      }
      removeClass(record.element, "pressed");
      removeClass(record.element, "holding");
      record.suppressClickUntil = now() + 400;
      updateButtonAvailability();
    }

    function clearSession() {
      sessionVersion += 1;
      token = "";
      removeStorage(tokenKey);
      pending = false;
      connecting = false;
      probeInFlight = false;
      connected = false;
      stopHold();
      stopStatePolling();
      cancelReconnect();
      releaseWakeLock();
      buttonRecords = [];
      clearContainer(buttonsElement);
      reconnectDelay = reconnectBaseDelay;
      updateButtonAvailability();
    }

    function showPairing(message) {
      stopStatePolling();
      cancelReconnect();
      connected = false;
      stopHold();
      updateButtonAvailability();
      setHidden(deckView, true);
      setHidden(pairView, false);
      setText(pairError, message || "");
      setHidden(pairError, !message);
      setConnectionStatus("Niet verbonden", true);
      pairCode.value = "";
      pairSubmit.disabled = false;
      lockButton.disabled = false;
      try {
        pairCode.focus();
      } catch (error) {
      }
    }

    function showDeck() {
      setHidden(pairView, true);
      setHidden(deckView, false);
      setHidden(pairError, true);
    }

    function handleUnauthorized() {
      clearSession();
      showPairing("De sessie is verlopen of de pc is opnieuw gestart. Koppel opnieuw.");
    }

    function scheduleReconnect() {
      if (reconnectTimer !== null || !token || manuallyLocked || pending || connecting || probeInFlight) {
        return;
      }
      connected = false;
      updateButtonAvailability();
      setConnectionStatus("Offline – opnieuw proberen", true);
      var delay = reconnectDelay;
      reconnectDelay = Math.min(reconnectDelay * 2, reconnectMaxDelay);
      reconnectTimer = window.setTimeout(function () {
        reconnectTimer = null;
        probeConnection();
      }, delay);
    }

    function handleConnectionFailure(error) {
      if (error && error.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!token || manuallyLocked) {
        return;
      }
      if (error && !error.network && error.status > 0 && error.status < 500) {
        connected = false;
        stopStatePolling();
        stopHold();
        updateButtonAvailability();
        setText(actionMessage, error.message);
        setConnectionStatus("Controleer de configuratie", true);
        return;
      }
      connected = false;
      stopStatePolling();
      stopHold();
      setConnectionStatus("Offline", true);
      setText(actionMessage, "Verbinding verbroken. Opnieuw proberen…");
      scheduleReconnect();
    }

    function probeConnection() {
      if (!token || manuallyLocked || pending || connecting || probeInFlight) {
        return;
      }
      stopHold();
      connected = false;
      probeInFlight = true;
      updateButtonAvailability();
      setConnectionStatus("Opnieuw verbinden…", true);
      request("GET", "/api/health", null, function (error, data, status, stale) {
        if (stale) {
          return;
        }
        probeInFlight = false;
        updateButtonAvailability();
        if (error) {
          if (error.status === 401) {
            handleUnauthorized();
          } else {
            scheduleReconnect();
          }
          return;
        }
        connect();
      });
    }

    function connect() {
      if (!token || manuallyLocked || pending || connecting || probeInFlight) {
        return;
      }
      stopHold();
      cancelReconnect();
      stopStatePolling();
      connecting = true;
      connected = false;
      updateButtonAvailability();
      showDeck();
      setConnectionStatus("Verbinden…", true);
      setText(actionMessage, "Verbinden met de pc…");
      request("GET", "/api/config", null, function (error, data, status, stale) {
        if (stale) {
          return;
        }
        connecting = false;
        updateButtonAvailability();
        if (error) {
          handleConnectionFailure(error);
          return;
        }
        renderButtons(data && data.buttons ? data.buttons : []);
        connected = true;
        updateButtonAvailability();
        reconnectDelay = reconnectBaseDelay;
        setConnectionStatus("Online", false);
        showDeck();
        startStatePolling();
        requestWakeLock();
      });
    }

    function updateState(data) {
      for (var i = 0; i < buttonRecords.length; i += 1) {
        var record = buttonRecords[i];
        if (record.config.state !== "volumeMuted") {
          continue;
        }
        var muted = data ? data.volumeMuted : null;
        if (typeof muted === "boolean") {
          record.element.setAttribute("aria-pressed", muted ? "true" : "false");
          removeClass(record.element, "state-unknown");
          if (muted) {
            addClass(record.element, "is-muted");
          } else {
            removeClass(record.element, "is-muted");
          }
          setText(record.stateElement, muted ? "Gedempt" : "Geluid aan");
        } else {
          record.element.setAttribute("aria-pressed", "mixed");
          removeClass(record.element, "is-muted");
          addClass(record.element, "state-unknown");
          setText(record.stateElement, "Status onbekend");
        }
      }
    }

    function refreshState() {
      if (stateInFlight || !token || !connected || manuallyLocked || pending || document.hidden) {
        return;
      }
      var hasState = false;
      for (var i = 0; i < buttonRecords.length; i += 1) {
        if (buttonRecords[i].config.state) {
          hasState = true;
          break;
        }
      }
      if (!hasState) {
        return;
      }
      var requestId = ++stateRequestId;
      stateInFlight = true;
      request("GET", "/api/state", null, function (error, data, status, stale) {
        if (stale || requestId !== stateRequestId) {
          return;
        }
        stateInFlight = false;
        if (error) {
          if (error.status === 401) {
            handleUnauthorized();
          } else if (error.network || error.status >= 500 || error.status === 0) {
            handleConnectionFailure(error);
          } else {
            updateState({volumeMuted: null});
          }
          return;
        }
        updateState(data || {});
      });
    }

    function startStatePolling() {
      stopStatePolling();
      var hasState = false;
      for (var i = 0; i < buttonRecords.length; i += 1) {
        if (buttonRecords[i].config.state) {
          hasState = true;
          break;
        }
      }
      if (!hasState || !token || manuallyLocked) {
        return;
      }
      stateTimer = window.setInterval(refreshState, stateInterval);
      refreshState();
    }

    function runAction(record) {
      if (pending || !token || manuallyLocked || !connected || connecting || probeInFlight || (activeHold && activeHold !== record)) {
        return false;
      }
      pending = true;
      updateButtonAvailability();
      addClass(record.element, "pressed");
      setText(actionMessage, record.config.label + "…");
      if (window.navigator && typeof window.navigator.vibrate === "function") {
        try {
          window.navigator.vibrate(20);
        } catch (error) {
        }
      }
      request("POST", "/api/actions/" + encodeURIComponent(record.config.id), null, function (error, data, status, stale) {
        if (stale) {
          return;
        }
        pending = false;
        updateButtonAvailability();
        if (!record.holding) {
          removeClass(record.element, "pressed");
        }
        if (error) {
          setText(actionMessage, error.message);
          if (error.status === 401) {
            handleUnauthorized();
          } else if (error.network || error.status >= 500 || error.status === 0) {
            handleConnectionFailure(error);
          }
          return;
        }
        connected = true;
        cancelReconnect();
        reconnectDelay = reconnectBaseDelay;
        updateButtonAvailability();
        setConnectionStatus("Online", false);
        setText(actionMessage, record.config.label + " uitgevoerd.");
        if (stateTimer === null) {
          startStatePolling();
        } else {
          refreshState();
        }
      });
      return true;
    }

    function startHold(record, event) {
      if (pending || activeHold || !token || manuallyLocked || !connected || connecting || probeInFlight) {
        return;
      }
      if (event && event.type === "mousedown" && typeof event.button !== "undefined" && event.button !== 0) {
        return;
      }
      if (event && event.type === "touchstart") {
        preventDefault(event);
      }
      activeHold = record;
      record.holding = true;
      updateButtonAvailability();
      record.suppressClickUntil = now() + 1000;
      addClass(record.element, "holding");
      if (!runAction(record)) {
        stopHold();
        return;
      }
      record.holdTimer = window.setTimeout(function () {
        if (activeHold !== record) {
          return;
        }
        record.repeatTimer = window.setInterval(function () {
          if (activeHold === record && record.holding && !pending) {
            if (!runAction(record)) {
              stopHold();
            }
          }
        }, repeatInterval);
      }, holdDelay);
    }

    function bindButton(record) {
      if (record.config.repeat) {
        addClass(record.element, "repeat-button");
        on(record.element, "mousedown", function (event) {
          startHold(record, event || window.event);
        });
        on(record.element, "touchstart", function (event) {
          startHold(record, event || window.event);
        });
        on(record.element, "mouseleave", stopHold);
        on(record.element, "touchcancel", stopHold);
        on(record.element, "contextmenu", function (event) {
          preventDefault(event || window.event);
        });
        on(record.element, "click", function (event) {
          event = event || window.event;
          if (now() < record.suppressClickUntil) {
            preventDefault(event);
            return;
          }
          if (!event || typeof event.detail === "undefined" || event.detail === 0) {
            runAction(record);
          }
          preventDefault(event);
        });
      } else {
        on(record.element, "click", function () {
          runAction(record);
        });
      }
    }

    function renderButtons(configs) {
      stopHold();
      stopStatePolling();
      clearContainer(buttonsElement);
      buttonRecords = [];
      for (var i = 0; i < configs.length; i += 1) {
        var config = configs[i];
        var element = document.createElement("button");
        element.type = "button";
        element.className = "deck-button";
        element.setAttribute("data-color", config.color);
        element.setAttribute("data-id", config.id);
        element.setAttribute("aria-label", config.label);
        var icon = document.createElement("span");
        icon.className = "button-icon";
        icon.setAttribute("aria-hidden", "true");
        setText(icon, config.icon);
        var label = document.createElement("span");
        label.className = "button-label";
        setText(label, config.label);
        element.appendChild(icon);
        element.appendChild(label);
        var stateElement = null;
        if (config.state) {
          element.setAttribute("aria-pressed", "mixed");
          stateElement = document.createElement("span");
          stateElement.className = "button-state";
          stateElement.setAttribute("aria-live", "polite");
          setText(stateElement, "Status opvragen…");
          element.appendChild(stateElement);
        }
        var record = {
          config: config,
          element: element,
          iconElement: icon,
          stateElement: stateElement,
          holding: false,
          holdTimer: null,
          repeatTimer: null,
          suppressClickUntil: 0
        };
        buttonRecords.push(record);
        bindButton(record);
        buttonsElement.appendChild(element);
      }
    }

    function requestWakeLock() {
      if (wakeLock || !token || !connected || manuallyLocked || !window.navigator || !window.navigator.wakeLock || document.visibilityState === "hidden" || document.hidden) {
        return;
      }
      var version = sessionVersion;
      try {
        var request = window.navigator.wakeLock.request("screen");
        if (request && typeof request.then === "function") {
          request.then(function (lock) {
            if (version !== sessionVersion || !connected || manuallyLocked || document.hidden) {
              if (lock && typeof lock.release === "function") {
                try {
                  lock.release();
                } catch (error) {
                }
              }
              return;
            }
            wakeLock = lock;
            if (lock && typeof lock.addEventListener === "function") {
              lock.addEventListener("release", function () {
                if (wakeLock === lock) {
                  wakeLock = null;
                }
              });
            }
          }, function () {
            if (version === sessionVersion) {
              wakeLock = null;
            }
          });
        } else {
          wakeLock = request;
        }
      } catch (error) {
        wakeLock = null;
      }
    }

    function fullscreenElement() {
      return document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement;
    }

    function toggleFullscreen() {
      try {
        if (fullscreenElement()) {
          var exit = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen || document.mozCancelFullScreen || document.msExitFullscreen;
          if (exit) {
            exit.call(document);
          }
          return;
        }
        var element = document.documentElement;
        var request = element.requestFullscreen || element.webkitRequestFullscreen || element.webkitRequestFullScreen || element.mozRequestFullScreen || element.msRequestFullscreen;
        if (!request) {
          setText(actionMessage, "Volledig scherm wordt niet door deze browser ondersteund.");
          return;
        }
        var result = request.call(element);
        if (result && typeof result.then === "function") {
          result.then(null, function () {
            setText(actionMessage, "Volledig scherm kon niet worden geopend.");
          });
        }
      } catch (error) {
        setText(actionMessage, "Volledig scherm wordt niet door deze browser ondersteund.");
      }
    }

    function pair(event) {
      preventDefault(event || window.event);
      if (pairSubmit.disabled) {
        return;
      }
      var code = pairCode.value.replace(/^\s+|\s+$/g, "");
      if (!/^\d{6}$/.test(code)) {
        setText(pairError, "Voer de zes cijfers van de koppelcode in.");
        setHidden(pairError, false);
        return;
      }
      setHidden(pairError, true);
      pairSubmit.disabled = true;
      request("POST", "/api/pair", JSON.stringify({code: code}), function (error, data, status, stale) {
        if (stale) {
          return;
        }
        pairSubmit.disabled = false;
        if (error) {
          setText(pairError, error.message);
          setHidden(pairError, false);
          try {
            pairCode.select();
          } catch (selectError) {
          }
          return;
        }
        clearSession();
        token = data.token;
        writeStorage(tokenKey, token);
        manuallyLocked = false;
        connect();
      });
    }

    function lock() {
      if (manuallyLocked) {
        return;
      }
      manuallyLocked = true;
      sessionVersion += 1;
      connected = false;
      lockButton.disabled = true;
      stopStatePolling();
      cancelReconnect();
      stopHold();
      updateButtonAvailability();
      function finish() {
        clearSession();
        showPairing();
      }
      if (token) {
        request("POST", "/api/logout", null, function (error, data, status, stale) {
          if (!stale) {
            finish();
          }
        });
      } else {
        finish();
      }
    }

    function start() {
      if (started || destroyed) {
        return;
      }
      started = true;
      listen(pairForm, "submit", pair);
      listen(lockButton, "click", lock);
      listen(fullscreenButton, "click", toggleFullscreen);
      listen(window, "pageshow", function () {
        if (token && !manuallyLocked) {
          connect();
        }
      });
      listen(document, "mouseup", stopHold);
      listen(document, "touchend", stopHold);
      listen(document, "touchcancel", stopHold);
      listen(window, "blur", stopHold);
      listen(window, "online", function () {
        if (token && !manuallyLocked) {
          reconnectDelay = reconnectBaseDelay;
          connect();
        }
      });
      listen(window, "offline", function () {
        if (token && !manuallyLocked) {
          connected = false;
          stopStatePolling();
          stopHold();
          updateButtonAvailability();
          setConnectionStatus("Offline", true);
          scheduleReconnect();
        }
      });
      listen(document, "visibilitychange", function () {
        var visible = document.visibilityState === "visible" || !document.hidden;
        if (visible) {
          requestWakeLock();
          if (token && !manuallyLocked) {
            if (!connected || reconnectTimer !== null) {
              connect();
            } else {
              refreshState();
            }
          }
          if (stateTimer === null && connected) {
            startStatePolling();
          }
        } else {
          stopStatePolling();
          stopHold();
        }
      });
      if (token) {
        showDeck();
        connect();
      } else {
        showPairing();
      }
    }

    function stop() {
      if (destroyed) {
        return;
      }
      destroyed = true;
      manuallyLocked = true;
      for (var i = 0; i < globalListeners.length; i += 1) {
        var listener = globalListeners[i];
        off(listener.target, listener.type, listener.handler);
      }
      globalListeners = [];
      clearSession();
      showPairing();
    }

    return {
      start: start,
      stop: stop,
      connect: connect,
      refreshState: refreshState
    };
  }

  if (typeof module === "object" && module && module.exports) {
    module.exports = createApp;
  } else {
    root.streamdeckApp = createApp(root, root.document);
    root.streamdeckApp.start();
  }
}(typeof window !== "undefined" ? window : this));
