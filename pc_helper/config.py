import copy
import json
import ntpath
import os
import re
import shutil
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

from .keys import validate_hotkey

ALLOWED_COLORS = frozenset({"violet", "red", "blue", "green", "amber", "slate"})
BUTTON_ID = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")
PROFILE_ID = re.compile(r"[a-z0-9][a-z0-9-]{0,31}")
SETTINGS_FIELDS = frozenset({"id", "label", "icon", "color", "repeat", "state", "keys"})


class ConfigError(ValueError):
    pass


class ConfigWriteError(RuntimeError):
    pass


def _required_string(value, name, maximum):
    if not isinstance(value, str) or not value.strip() or len(value) > maximum:
        raise ConfigError(f"{name} moet tekst zijn met maximaal {maximum} tekens.")
    return value.strip()


def _validate_action(action):
    if not isinstance(action, dict):
        raise ConfigError("Elke knop heeft een actie-object nodig.")
    action_type = action.get("type")
    if action_type == "hotkey":
        try:
            action["keys"] = validate_hotkey(action.get("keys"))
        except ValueError as error:
            raise ConfigError(str(error)) from error
    elif action_type == "url":
        url = _required_string(action.get("url"), "De URL", 2048)
        parsed = urlsplit(url)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc or parsed.username or parsed.password:
            raise ConfigError("Alleen geldige HTTP- en HTTPS-URL's zonder inloggegevens zijn toegestaan.")
        action["url"] = url
    elif action_type == "app":
        path = _required_string(action.get("path"), "Het app-pad", 512)
        if not ntpath.isabs(path):
            raise ConfigError("Het app-pad moet absoluut zijn.")
        arguments = action.get("args", [])
        if not isinstance(arguments, list) or len(arguments) > 16:
            raise ConfigError("App-argumenten moeten een lijst met maximaal 16 items zijn.")
        if any(not isinstance(argument, str) or len(argument) > 256 for argument in arguments):
            raise ConfigError("Elk app-argument moet tekst zijn met maximaal 256 tekens.")
        action["path"] = path
        action["args"] = arguments
    else:
        raise ConfigError("Ondersteunde actietypes zijn hotkey, url en app.")


def _validate_button(button):
    if not isinstance(button, dict):
        raise ConfigError("Elke knop moet een object zijn.")
    identifier = button.get("id")
    if not isinstance(identifier, str) or not BUTTON_ID.fullmatch(identifier):
        raise ConfigError("Een knop-id bevat alleen kleine letters, cijfers en streepjes.")
    button["label"] = _required_string(button.get("label"), "Het label", 40)
    button["icon"] = _required_string(button.get("icon"), "Het icoon", 16)
    if button.get("color") not in ALLOWED_COLORS:
        raise ConfigError("Kies een ondersteunde knopkleur.")
    if not isinstance(button.get("repeat", False), bool):
        raise ConfigError("De repeat-instelling moet waar of onwaar zijn.")
    if button.get("state") not in (None, "volumeMuted"):
        raise ConfigError("De statusinstelling wordt niet ondersteund.")
    _validate_action(button.get("action"))
    return button


def _validate_buttons(buttons):
    if not isinstance(buttons, list) or not 1 <= len(buttons) <= 24:
        raise ConfigError("Een profiel heeft 1 tot 24 knoppen nodig.")
    identifiers = set()
    for button in buttons:
        _validate_button(button)
        identifier = button["id"]
        if identifier in identifiers:
            raise ConfigError(f"Dubbele knop-id: {identifier}")
        identifiers.add(identifier)
    return buttons


def validate_config(data):
    data = copy.deepcopy(data)
    if not isinstance(data, dict):
        raise ConfigError("De configuratie moet een JSON-object zijn.")
    version = data.get("version")
    if version == 1:
        _validate_buttons(data.get("buttons"))
        return data
    if version != 2:
        raise ConfigError("De configuratie moet versie 1 of 2 hebben.")
    profiles = data.get("profiles")
    if not isinstance(profiles, list) or not 1 <= len(profiles) <= 8:
        raise ConfigError("De configuratie heeft 1 tot 8 profielen nodig.")
    identifiers = set()
    for profile in profiles:
        if not isinstance(profile, dict):
            raise ConfigError("Elk profiel moet een object zijn.")
        identifier = profile.get("id")
        if not isinstance(identifier, str) or not PROFILE_ID.fullmatch(identifier):
            raise ConfigError("Een profiel-id bevat alleen kleine letters, cijfers en streepjes.")
        if identifier in identifiers:
            raise ConfigError(f"Dubbel profiel-id: {identifier}")
        identifiers.add(identifier)
        profile["label"] = _required_string(profile.get("label"), "Het profiel-label", 40)
        _validate_buttons(profile.get("buttons"))
    active = data.get("activeProfile")
    if not isinstance(active, str) or active not in identifiers:
        raise ConfigError("Het actieve profiel bestaat niet.")
    return data


def active_profile(config):
    if config.get("version") == 2:
        return config["activeProfile"]
    return "default"


def profile_list(config):
    if config.get("version") == 2:
        return config["profiles"]
    return [{"id": "default", "label": "Algemeen", "buttons": config["buttons"]}]


def find_profile(config, profile_id=None):
    selected = profile_id or active_profile(config)
    for profile in profile_list(config):
        if profile["id"] == selected:
            return profile
    return None


def profile_buttons(config, profile_id=None):
    profile = find_profile(config, profile_id)
    return profile["buttons"] if profile else None


def public_profiles(config):
    return [{"id": profile["id"], "label": profile["label"]} for profile in profile_list(config)]


def public_buttons(config, profile_id=None):
    buttons = profile_buttons(config, profile_id)
    if buttons is None:
        raise ConfigError("Het opgevraagde profiel bestaat niet.")
    return [
        {
            "id": button["id"],
            "label": button["label"],
            "icon": button["icon"],
            "color": button["color"],
            "repeat": button.get("repeat", False),
            "state": button.get("state"),
        }
        for button in buttons
    ]


def public_config(config):
    return {
        "buttons": public_buttons(config),
        "activeProfile": active_profile(config),
        "profiles": public_profiles(config),
    }


def action_for(config, identifier, profile_id=None):
    buttons = profile_buttons(config, profile_id)
    if buttons is None:
        return None
    for button in buttons:
        if button["id"] == identifier:
            return button["action"]
    return None


def settings_view(config):
    profile = find_profile(config)
    if profile is None:
        raise ConfigError("Het actieve profiel bestaat niet.")
    buttons = []
    profile_editable = True
    for button in profile["buttons"]:
        item = {
            "id": button["id"],
            "label": button["label"],
            "icon": button["icon"],
            "color": button["color"],
            "repeat": button.get("repeat", False),
            "state": button.get("state"),
        }
        editable = button["action"].get("type") == "hotkey"
        item["editable"] = editable
        if editable:
            item["keys"] = list(button["action"]["keys"])
        else:
            profile_editable = False
        buttons.append(item)
    return {
        "activeProfile": active_profile(config),
        "profileLabel": profile["label"],
        "profileEditable": profile_editable,
        "profiles": public_profiles(config),
        "buttons": buttons,
    }


def migrate_legacy(config):
    return {
        "version": 2,
        "activeProfile": "default",
        "profiles": [
            {
                "id": "default",
                "label": "Algemeen",
                "buttons": copy.deepcopy(config["buttons"]),
            }
        ],
    }


def ensure_profiles(config, example):
    if config.get("version") == 2:
        return config
    migrated = migrate_legacy(config)
    if example.get("version") == 2:
        identifiers = {profile["id"] for profile in migrated["profiles"]}
        for profile in example["profiles"]:
            if profile["id"] not in identifiers:
                migrated["profiles"].append(copy.deepcopy(profile))
                identifiers.add(profile["id"])
    return validate_config(migrated)


def validate_settings_buttons(buttons):
    if not isinstance(buttons, list) or not 1 <= len(buttons) <= 24:
        raise ConfigError("Een profiel heeft 1 tot 24 knoppen nodig.")
    normalized = []
    for button in buttons:
        if not isinstance(button, dict):
            raise ConfigError("Elke knop moet een object zijn.")
        if any(field not in SETTINGS_FIELDS for field in button):
            raise ConfigError("Instellingen accepteren alleen knopgegevens en hotkeys.")
        if "keys" not in button:
            raise ConfigError("Elke knop heeft een hotkey nodig.")
        candidate = {
            "id": button.get("id"),
            "label": button.get("label"),
            "icon": button.get("icon"),
            "color": button.get("color"),
            "repeat": button.get("repeat", False),
            "state": button.get("state"),
            "action": {"type": "hotkey", "keys": button.get("keys")},
        }
        _validate_button(candidate)
        normalized.append(candidate)
    return _validate_buttons(normalized)


def update_settings(config, profile_id, buttons):
    updated = copy.deepcopy(config)
    if updated.get("version") == 1:
        updated = migrate_legacy(updated)
    profile = find_profile(updated, profile_id)
    if profile is None:
        raise ConfigError("Het opgevraagde profiel bestaat niet.")
    if any(button["action"].get("type") != "hotkey" for button in profile["buttons"]):
        raise ConfigError("Dit profiel bevat URL- of programma-acties en wordt via config.json bewerkt.")
    profile["buttons"] = validate_settings_buttons(buttons)
    updated["activeProfile"] = profile_id
    return validate_config(updated)


def set_active_profile(config, profile_id):
    updated = copy.deepcopy(config)
    if updated.get("version") == 1:
        updated = migrate_legacy(updated)
    if find_profile(updated, profile_id) is None:
        raise ConfigError("Het opgevraagde profiel bestaat niet.")
    updated["activeProfile"] = profile_id
    return validate_config(updated)


def load_config(path):
    try:
        with Path(path).open(encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, json.JSONDecodeError, UnicodeDecodeError) as error:
        raise ConfigError(f"Kan configuratie niet lezen: {error}") from error
    return validate_config(data)


def ensure_config(path, example_path):
    path = Path(path)
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(example_path, path)
    config = load_config(path)
    example = load_config(example_path)
    return ensure_profiles(config, example)


def save_config(path, config):
    validated = validate_config(config)
    path = Path(path)
    temporary = None
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=str(path.parent),
            prefix=path.name + ".",
            suffix=".tmp",
            delete=False,
        ) as handle:
            temporary = Path(handle.name)
            json.dump(validated, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    except (OSError, TypeError, ValueError) as error:
        if temporary is not None:
            try:
                temporary.unlink()
            except OSError:
                pass
        raise ConfigWriteError(f"Kan configuratie niet opslaan: {error}") from error
    return validated
