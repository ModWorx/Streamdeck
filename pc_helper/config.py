import copy
import json
import ntpath
import re
import shutil
from pathlib import Path
from urllib.parse import urlsplit

from .keys import validate_hotkey

ALLOWED_COLORS = frozenset({"violet", "red", "blue", "green", "amber", "slate"})
BUTTON_ID = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")


class ConfigError(ValueError):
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


def validate_config(data):
    data = copy.deepcopy(data)
    if not isinstance(data, dict) or data.get("version") != 1:
        raise ConfigError("De configuratie moet versie 1 hebben.")
    buttons = data.get("buttons")
    if not isinstance(buttons, list) or not 1 <= len(buttons) <= 24:
        raise ConfigError("De configuratie heeft 1 tot 24 knoppen nodig.")
    identifiers = set()
    for button in buttons:
        if not isinstance(button, dict):
            raise ConfigError("Elke knop moet een object zijn.")
        identifier = button.get("id")
        if not isinstance(identifier, str) or not BUTTON_ID.fullmatch(identifier):
            raise ConfigError("Een knop-id bevat alleen kleine letters, cijfers en streepjes.")
        if identifier in identifiers:
            raise ConfigError(f"Dubbele knop-id: {identifier}")
        identifiers.add(identifier)
        button["label"] = _required_string(button.get("label"), "Het label", 40)
        button["icon"] = _required_string(button.get("icon"), "Het icoon", 16)
        if button.get("color") not in ALLOWED_COLORS:
            raise ConfigError("Kies een ondersteunde knopkleur.")
        if not isinstance(button.get("repeat", False), bool):
            raise ConfigError("De repeat-instelling moet waar of onwaar zijn.")
        if button.get("state") not in (None, "volumeMuted"):
            raise ConfigError("De statusinstelling wordt niet ondersteund.")
        _validate_action(button.get("action"))
    return data


def load_config(path):
    try:
        with Path(path).open(encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, json.JSONDecodeError) as error:
        raise ConfigError(f"Kan configuratie niet lezen: {error}") from error
    return validate_config(data)


def ensure_config(path, example_path):
    path = Path(path)
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(example_path, path)
    return load_config(path)


def public_buttons(config):
    return [
        {
            "id": button["id"],
            "label": button["label"],
            "icon": button["icon"],
            "color": button["color"],
            "repeat": button.get("repeat", False),
            "state": button.get("state"),
        }
        for button in config["buttons"]
    ]


def action_for(config, identifier):
    for button in config["buttons"]:
        if button["id"] == identifier:
            return button["action"]
    return None
