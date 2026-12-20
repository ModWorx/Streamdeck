(function (root) {
  "use strict";

  function createSettingsApp(window, document, options) {
    options = options || {};
    var requestTimeout = typeof options.requestTimeout === "number" ? options.requestTimeout : 8000;
    var profileSelect = document.getElementById("settings-profile");
    var editor = document.getElementById("settings-editor");
    var login = document.getElementById("settings-login");
    var loginMessage = document.getElementById("settings-login-message");
    var buttonsElement = document.getElementById("settings-buttons");
    var message = document.getElementById("settings-message");
    var connection = document.getElementById("settings-connection");
    var saveButton = document.getElementById("settings-save");
    var addButton = document.getElementById("settings-add");
    var retryButton = document.getElementById("settings-retry");
    var backLink = document.getElementById("settings-back");
    var token = readStorage("streamdeck-session");
    var data = null;
    var rows = [];
    var pending = false;
    var dirty = false;
    var requestSerial = 0;
    var started = false;

    function trim(value) {
      return String(value === null || typeof value === "undefined" ? "" : value).replace(/^\s+|\s+$/g, "");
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

    function preventDefault(event) {
      if (event && event.preventDefault) {
        event.preventDefault();
      } else if (event) {
        event.returnValue = false;
      }
    }

    function clearContainer(element) {
      while (element.firstChild) {
        element.removeChild(element.firstChild);
      }
    }

    function readStorage(key) {
      try {
        return window.sessionStorage.getItem(key) || "";
      } catch (error) {
        return "";
      }
    }

    function removeStorage(key) {
      try {
        window.sessionStorage.removeItem(key);
      } catch (error) {
      }
    }

    function makeError(messageText, network, status) {
      var error = new Error(messageText);
      error.network = !!network;
      error.status = status || 0;
      return error;
    }

    function request(method, path, body, callback) {
      var xhr;
      var completed = false;
      function finish(error, result, status) {
        if (completed) {
          return;
        }
        completed = true;
        callback(error, result, status || 0);
      }
      try {
        xhr = new window.XMLHttpRequest();
        xhr.onreadystatechange = function () {
          if (xhr.readyState !== 4) {
            return;
          }
          var result = null;
          var parseFailed = false;
          if (xhr.responseText) {
            try {
              result = JSON.parse(xhr.responseText);
            } catch (error) {
              parseFailed = true;
            }
          }
          if (xhr.status === 0) {
            finish(makeError("De pc is niet bereikbaar.", true, 0), null, 0);
            return;
          }
          if (xhr.status < 200 || xhr.status >= 300) {
            var text = result && result.error ? result.error : "De pc gaf een fout (" + xhr.status + ").";
            finish(makeError(text, false, xhr.status), result, xhr.status);
            return;
          }
          if (parseFailed) {
            finish(makeError("De pc gaf een ongeldig antwoord.", false, xhr.status), null, xhr.status);
            return;
          }
          finish(null, result || {}, xhr.status);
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

    function setConnection(text, offline) {
      setText(connection, text);
      if (offline) {
        addClass(connection, "offline");
      } else {
        removeClass(connection, "offline");
      }
    }

    function setMessage(text, isError) {
      setText(message, text || "");
      setHidden(message, !text);
      if (isError) {
        addClass(message, "error");
      } else {
        removeClass(message, "error");
      }
    }

    function updateAvailability() {
      var editable = !!data && data.profileEditable === true;
      profileSelect.disabled = pending || !data;
      saveButton.disabled = pending || !editable;
      addButton.disabled = pending || !editable;
      retryButton.disabled = pending;
      for (var i = 0; i < rows.length; i += 1) {
        rows[i].removeButton.disabled = pending || !rows[i].editable;
        for (var j = 0; j < rows[i].controls.length; j += 1) {
          rows[i].controls[j].disabled = pending || !rows[i].editable;
        }
      }
    }

    function showLogin(text) {
      requestSerial += 1;
      pending = false;
      dirty = false;
      data = null;
      rows = [];
      token = "";
      removeStorage("streamdeck-session");
      clearContainer(buttonsElement);
      setHidden(editor, true);
      setHidden(login, false);
      setText(loginMessage, text);
      setConnection("Niet verbonden", true);
      setHidden(retryButton, true);
      updateAvailability();
    }

    function showEditor() {
      setHidden(login, true);
      setHidden(editor, false);
      setConnection("Verbonden", false);
    }

    function handleError(error, allowRetry) {
      if (error && error.status === 401) {
        showLogin("De sessie is verlopen. Koppel het apparaat opnieuw via de Streamdeck.");
        return;
      }
      if (!data) {
        setHidden(login, true);
        setHidden(editor, false);
      }
      setMessage(error && error.message ? error.message : "Er ging iets mis.", true);
      setConnection(error && error.network ? "Offline" : "Controleer de invoer", true);
      setHidden(retryButton, !allowRetry);
    }

    function markDirty() {
      if (pending) {
        return;
      }
      dirty = true;
      setMessage("Nog niet opgeslagen.", false);
    }

    function makeInput(value, field, maximum) {
      var input = document.createElement("input");
      input.type = "text";
      input.setAttribute("type", "text");
      input.setAttribute("data-field", field);
      input.setAttribute("autocomplete", "off");
      input.setAttribute("maxlength", String(maximum));
      input.value = value || "";
      on(input, "input", markDirty);
      on(input, "change", markDirty);
      return input;
    }

    function makeSelect(field, values, selected) {
      var select = document.createElement("select");
      select.setAttribute("data-field", field);
      for (var i = 0; i < values.length; i += 1) {
        var option = document.createElement("option");
        option.value = values[i][0];
        option.setAttribute("value", values[i][0]);
        setText(option, values[i][1]);
        select.appendChild(option);
      }
      select.value = selected;
      on(select, "change", markDirty);
      return select;
    }

    function makeField(caption, control, wide) {
      var label = document.createElement("label");
      label.className = wide ? "settings-field settings-field-wide" : "settings-field";
      var text = document.createElement("span");
      setText(text, caption);
      label.appendChild(text);
      label.appendChild(control);
      return label;
    }

    function makeRepeat(value) {
      var label = document.createElement("label");
      label.className = "settings-check";
      var input = document.createElement("input");
      input.type = "checkbox";
      input.setAttribute("type", "checkbox");
      input.setAttribute("data-field", "repeat");
      input.checked = !!value;
      var text = document.createElement("span");
      setText(text, "Herhalen terwijl de knop ingedrukt blijft");
      label.appendChild(input);
      label.appendChild(text);
      on(input, "change", markDirty);
      return {label: label, input: input};
    }

    function removeRow(row) {
      if (pending || !row.editable) {
        return;
      }
      for (var i = 0; i < rows.length; i += 1) {
        if (rows[i] === row) {
          rows.splice(i, 1);
          buttonsElement.removeChild(row.element);
          dirty = true;
          setMessage("Knop verwijderd. Sla op om de wijziging te bewaren.", false);
          updateAvailability();
          return;
        }
      }
    }

    function createRow(button) {
      var row = {
        source: button,
        editable: button.editable !== false,
        element: document.createElement("section"),
        removeButton: null,
        controls: []
      };
      row.element.className = "settings-row";
      row.element.setAttribute("data-id", button.id);
      var header = document.createElement("div");
      header.className = "settings-row-header";
      var identifier = document.createElement("span");
      identifier.className = "settings-row-id";
      setText(identifier, button.id);
      header.appendChild(identifier);
      var removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.className = "settings-delete";
      setText(removeButton, "Verwijderen");
      on(removeButton, "click", function (event) {
        preventDefault(event || window.event);
        removeRow(row);
      });
      row.removeButton = removeButton;
      header.appendChild(removeButton);
      row.element.appendChild(header);
      if (!row.editable) {
        var note = document.createElement("p");
        note.className = "settings-readonly";
        setText(note, "Deze URL- of programma-actie wordt alleen via config.json bewerkt.");
        row.element.appendChild(note);
        rows.push(row);
        buttonsElement.appendChild(row.element);
        updateAvailability();
        return row;
      }
      var fields = document.createElement("div");
      fields.className = "settings-fields";
      row.labelInput = makeInput(button.label, "label", 40);
      row.iconInput = makeInput(button.icon, "icon", 16);
      row.colorSelect = makeSelect("color", [
        ["violet", "Violet"],
        ["red", "Rood"],
        ["blue", "Blauw"],
        ["green", "Groen"],
        ["amber", "Amber"],
        ["slate", "Grijs"]
      ], button.color);
      row.keysInput = makeInput(button.keys ? button.keys.join(", ") : "", "keys", 100);
      row.stateSelect = makeSelect("state", [["", "Geen status"], ["volumeMuted", "Windows-mute"]], button.state || "");
      var repeat = makeRepeat(button.repeat);
      row.repeatInput = repeat.input;
      row.controls = [row.labelInput, row.iconInput, row.colorSelect, row.keysInput, row.stateSelect, row.repeatInput];
      fields.appendChild(makeField("Label", row.labelInput, true));
      fields.appendChild(makeField("Icoon", row.iconInput, false));
      fields.appendChild(makeField("Kleur", row.colorSelect, false));
      fields.appendChild(makeField("Sneltoets (bijvoorbeeld ctrl, a)", row.keysInput, true));
      fields.appendChild(makeField("Status", row.stateSelect, false));
      fields.appendChild(repeat.label);
      row.element.appendChild(fields);
      rows.push(row);
      buttonsElement.appendChild(row.element);
      updateAvailability();
      return row;
    }

    function renderProfiles() {
      clearContainer(profileSelect);
      for (var i = 0; i < data.profiles.length; i += 1) {
        var profile = data.profiles[i];
        var option = document.createElement("option");
        option.value = profile.id;
        option.setAttribute("value", profile.id);
        setText(option, profile.label);
        profileSelect.appendChild(option);
      }
      profileSelect.value = data.activeProfile;
    }

    function renderRows() {
      clearContainer(buttonsElement);
      rows = [];
      for (var i = 0; i < data.buttons.length; i += 1) {
        createRow(data.buttons[i]);
      }
      updateAvailability();
    }

    function renderAll() {
      renderProfiles();
      renderRows();
      showEditor();
      updateAvailability();
    }

    function loadSettings() {
      if (!token) {
        showLogin("Open de Streamdeck en koppel dit apparaat eerst met de zescijferige code.");
        return;
      }
      var serial = ++requestSerial;
      pending = true;
      setHidden(login, true);
      setHidden(editor, false);
      setMessage("Instellingen laden…", false);
      setHidden(retryButton, true);
      updateAvailability();
      request("GET", "/api/settings", null, function (error, result) {
        if (serial !== requestSerial) {
          return;
        }
        pending = false;
        if (error) {
          handleError(error, true);
          updateAvailability();
          return;
        }
        data = result;
        dirty = false;
        renderAll();
        setMessage("", false);
        setHidden(retryButton, true);
        updateAvailability();
      });
    }

    function parseKeys(value) {
      var normalized = trim(value).toLowerCase().replace(/\+/g, " ").replace(/,/g, " ");
      var parts = normalized.split(/\s+/);
      var keys = [];
      for (var i = 0; i < parts.length; i += 1) {
        if (parts[i]) {
          keys.push(parts[i]);
        }
      }
      if (!keys.length) {
        throw new Error("Vul een sneltoets in, bijvoorbeeld ctrl, a.");
      }
      return keys;
    }

    function collectButtons() {
      if (!rows.length) {
        throw new Error("Een profiel heeft minstens één knop nodig.");
      }
      var result = [];
      for (var i = 0; i < rows.length; i += 1) {
        var row = rows[i];
        if (!row.editable) {
          throw new Error("URL- en programma-acties kunnen alleen via config.json worden bewerkt.");
        }
        var label = trim(row.labelInput.value);
        var icon = trim(row.iconInput.value);
        if (!label || !icon) {
          throw new Error("Elke knop heeft een label en een icoon nodig.");
        }
        result.push({
          id: row.source.id,
          label: label,
          icon: icon,
          color: row.colorSelect.value,
          repeat: !!row.repeatInput.checked,
          state: row.stateSelect.value || null,
          keys: parseKeys(row.keysInput.value)
        });
      }
      return result;
    }

    function saveSettings() {
      if (pending || !data || !data.profileEditable) {
        return;
      }
      var buttons;
      try {
        buttons = collectButtons();
      } catch (error) {
        setMessage(error.message, true);
        return;
      }
      var serial = ++requestSerial;
      pending = true;
      setMessage("Opslaan op de pc…", false);
      setHidden(retryButton, true);
      updateAvailability();
      request("POST", "/api/settings", JSON.stringify({profile: data.activeProfile, buttons: buttons}), function (error, result) {
        if (serial !== requestSerial) {
          return;
        }
        pending = false;
        if (error) {
          handleError(error, false);
          updateAvailability();
          return;
        }
        data = result.settings;
        dirty = false;
        renderAll();
        setMessage("Opgeslagen. De Streamdeck gebruikt nu dit profiel.", false);
        setHidden(retryButton, true);
        updateAvailability();
      });
    }

    function confirmDiscard() {
      if (!dirty) {
        return true;
      }
      if (typeof window.confirm === "function") {
        return window.confirm("Je hebt niet-opgeslagen wijzigingen. Wil je ze weggooien?");
      }
      setMessage("Sla je wijzigingen eerst op voordat je verdergaat.", true);
      return false;
    }

    function activateProfile() {
      if (pending || !data) {
        return;
      }
      var selected = profileSelect.value;
      if (selected === data.activeProfile) {
        return;
      }
      if (!confirmDiscard()) {
        profileSelect.value = data.activeProfile;
        return;
      }
      var serial = ++requestSerial;
      pending = true;
      setMessage("Profiel wisselen…", false);
      setHidden(retryButton, true);
      updateAvailability();
      request("POST", "/api/settings/active", JSON.stringify({profile: selected}), function (error, result) {
        if (serial !== requestSerial) {
          return;
        }
        pending = false;
        if (error) {
          profileSelect.value = data.activeProfile;
          handleError(error, false);
          updateAvailability();
          return;
        }
        data = result.settings;
        dirty = false;
        renderAll();
        setMessage("Profiel actief. Ga terug naar de Streamdeck om de knoppen te gebruiken.", false);
        setHidden(retryButton, true);
        updateAvailability();
      });
    }

    function addSettingsButton() {
      if (pending || !data || !data.profileEditable) {
        return;
      }
      if (rows.length >= 24) {
        setMessage("Een profiel kan maximaal 24 knoppen bevatten.", true);
        return;
      }
      var base = "knop-" + new Date().getTime();
      var identifier = base;
      var suffix = 1;
      var found = true;
      while (found) {
        found = false;
        for (var i = 0; i < rows.length; i += 1) {
          if (rows[i].source.id === identifier) {
            found = true;
            identifier = base + "-" + suffix;
            suffix += 1;
            break;
          }
        }
      }
      createRow({
        id: identifier,
        label: "Nieuwe knop",
        icon: "🏁",
        color: "slate",
        repeat: false,
        state: null,
        keys: ["f13"],
        editable: true
      });
      dirty = true;
      setMessage("Knop toegevoegd. Stel de sneltoets in en sla op.", false);
      updateAvailability();
    }

    function start() {
      if (started) {
        return;
      }
      started = true;
      on(profileSelect, "change", activateProfile);
      on(saveButton, "click", saveSettings);
      on(addButton, "click", addSettingsButton);
      on(retryButton, "click", function () {
        if (confirmDiscard()) {
          loadSettings();
        }
      });
      on(backLink, "click", function (event) {
        if (pending || !confirmDiscard()) {
          preventDefault(event || window.event);
        }
      });
      if (token) {
        loadSettings();
      } else {
        showLogin("Open de Streamdeck en koppel dit apparaat eerst met de zescijferige code.");
      }
    }

    return {
      start: start,
      load: loadSettings,
      save: saveSettings,
      getData: function () {
        return data;
      }
    };
  }

  if (typeof module === "object" && module && module.exports) {
    module.exports = createSettingsApp;
  } else {
    root.streamdeckSettings = createSettingsApp(root, root.document);
    root.streamdeckSettings.start();
  }
}(typeof window !== "undefined" ? window : this));
