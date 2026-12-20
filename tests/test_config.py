import copy
import json
import tempfile
import unittest
from pathlib import Path

from pc_helper.config import (
    ConfigError,
    ensure_config,
    load_config,
    profile_buttons,
    public_buttons,
    save_config,
    set_active_profile,
    settings_view,
    update_settings,
    validate_config,
)

ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = ROOT / "config.example.json"


class ConfigTests(unittest.TestCase):
    def setUp(self):
        self.config = load_config(EXAMPLE)
        self.default = set_active_profile(self.config, "default")

    def payload(self, profile="default"):
        view = settings_view(set_active_profile(self.config, profile))
        return [
            {key: value for key, value in button.items() if key != "editable"}
            for button in view["buttons"]
        ]

    def test_example_has_general_and_simracing_profiles(self):
        self.assertEqual(self.config["version"], 2)
        self.assertEqual(self.config["activeProfile"], "iracing")
        self.assertEqual(
            {profile["id"] for profile in self.config["profiles"]},
            {"default", "iracing", "assetto-corsa"},
        )
        self.assertEqual(len(profile_buttons(self.config, "default")), 6)
        self.assertEqual(len(profile_buttons(self.config, "iracing")), 8)
        self.assertEqual(len(profile_buttons(self.config, "assetto-corsa")), 8)

    def test_public_buttons_hide_action_details(self):
        buttons = public_buttons(self.default)
        self.assertEqual(buttons[0]["id"], "discord-mute")
        self.assertNotIn("action", buttons[0])
        self.assertNotIn("keys", buttons[0])
        self.assertEqual(set(buttons[0]), {"id", "label", "icon", "color", "repeat", "state"})
        self.assertFalse(buttons[0]["repeat"])
        self.assertIsNone(buttons[0]["state"])
        self.assertTrue(buttons[2]["repeat"])
        self.assertEqual(buttons[1]["state"], "volumeMuted")

    def test_invalid_repeat_is_rejected(self):
        data = copy.deepcopy(self.default)
        profile_buttons(data, "default")[0]["repeat"] = "yes"
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_invalid_state_is_rejected(self):
        data = copy.deepcopy(self.default)
        profile_buttons(data, "default")[0]["state"] = "discordMuted"
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_duplicate_ids_are_rejected(self):
        data = copy.deepcopy(self.default)
        buttons = profile_buttons(data, "default")
        buttons[1]["id"] = buttons[0]["id"]
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_duplicate_profile_ids_are_rejected(self):
        data = copy.deepcopy(self.config)
        data["profiles"][1]["id"] = data["profiles"][0]["id"]
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_unknown_active_profile_is_rejected(self):
        data = copy.deepcopy(self.config)
        data["activeProfile"] = "unknown"
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_invalid_color_is_rejected(self):
        data = copy.deepcopy(self.default)
        profile_buttons(data, "default")[0]["color"] = "#ffffff"
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_invalid_hotkey_is_rejected(self):
        data = copy.deepcopy(self.default)
        profile_buttons(data, "default")[0]["action"]["keys"] = ["ctrl", "not-a-key"]
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_modifier_cannot_be_last_key(self):
        data = copy.deepcopy(self.default)
        profile_buttons(data, "default")[0]["action"]["keys"] = ["m", "ctrl"]
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_unsafe_urls_are_rejected(self):
        for url in ["javascript:alert(1)", "file:///C:/Windows/win.ini", "https://user:secret@example.com"]:
            with self.subTest(url=url):
                data = copy.deepcopy(self.default)
                profile_buttons(data, "default")[0]["action"] = {"type": "url", "url": url}
                with self.assertRaises(ConfigError):
                    validate_config(data)

    def test_relative_app_path_is_rejected(self):
        data = copy.deepcopy(self.default)
        profile_buttons(data, "default")[0]["action"] = {"type": "app", "path": "firefox.exe"}
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_unknown_action_type_is_rejected(self):
        data = copy.deepcopy(self.default)
        profile_buttons(data, "default")[0]["action"] = {"type": "command", "value": "calc"}
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_legacy_config_remains_valid(self):
        legacy = {"version": 1, "buttons": copy.deepcopy(profile_buttons(self.default, "default"))}
        validated = validate_config(legacy)
        self.assertEqual(validated["version"], 1)
        self.assertEqual(public_buttons(validated)[0]["id"], "discord-mute")

    def test_settings_view_exposes_only_hotkey_details(self):
        view = settings_view(self.default)
        self.assertTrue(view["profileEditable"])
        self.assertEqual(view["activeProfile"], "default")
        self.assertIn("keys", view["buttons"][0])
        self.assertNotIn("action", view["buttons"][0])
        self.assertTrue(view["buttons"][0]["editable"])

    def test_non_hotkey_profile_is_read_only(self):
        data = copy.deepcopy(self.default)
        profile_buttons(data, "default")[0]["action"] = {"type": "url", "url": "https://example.com"}
        data = validate_config(data)
        view = settings_view(data)
        self.assertFalse(view["profileEditable"])
        self.assertFalse(view["buttons"][0]["editable"])
        self.assertNotIn("keys", view["buttons"][0])
        self.assertNotIn("action", view["buttons"][0])
        with self.assertRaises(ConfigError):
            update_settings(data, "default", self.payload())

    def test_settings_update_and_profile_activation(self):
        payload = self.payload("iracing")
        payload[0]["label"] = "Pit limiter aangepast"
        payload[0]["keys"] = ["ctrl", "shift", "f12"]
        updated = update_settings(self.config, "iracing", payload)
        self.assertEqual(updated["activeProfile"], "iracing")
        changed = profile_buttons(updated, "iracing")[0]
        self.assertEqual(changed["label"], "Pit limiter aangepast")
        self.assertEqual(changed["action"]["keys"], ["ctrl", "shift", "f12"])
        activated = set_active_profile(updated, "assetto-corsa")
        self.assertEqual(activated["activeProfile"], "assetto-corsa")
        self.assertEqual(public_buttons(activated)[0]["id"], "ac-pit-limiter")

    def test_settings_reject_action_injection_and_unknown_fields(self):
        payload = self.payload("iracing")
        payload[0]["action"] = {"type": "app", "path": "C:\\Windows\\system32\\calc.exe"}
        with self.assertRaises(ConfigError):
            update_settings(self.config, "iracing", payload)
        payload = self.payload("iracing")
        payload[0]["unexpected"] = True
        with self.assertRaises(ConfigError):
            update_settings(self.config, "iracing", payload)

    def test_ensure_config_adds_sim_profiles_to_legacy_file(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "config.json"
            legacy = {"version": 1, "buttons": copy.deepcopy(profile_buttons(self.default, "default"))}
            path.write_text(json.dumps(legacy), encoding="utf-8")
            created = ensure_config(path, EXAMPLE)
            self.assertEqual(created["version"], 2)
            self.assertEqual(created["activeProfile"], "default")
            self.assertEqual(
                {profile["id"] for profile in created["profiles"]},
                {"default", "iracing", "assetto-corsa"},
            )
            self.assertEqual(profile_buttons(created, "default")[0]["id"], "discord-mute")

    def test_ensure_config_copies_example_once(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "nested" / "config.json"
            created = ensure_config(path, EXAMPLE)
            self.assertTrue(path.is_file())
            self.assertEqual(created["version"], 2)
            path.write_text(json.dumps({"version": 1, "buttons": []}), encoding="utf-8")
            with self.assertRaises(ConfigError):
                ensure_config(path, EXAMPLE)

    def test_save_config_roundtrip(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "config.json"
            updated = update_settings(self.config, "iracing", self.payload("iracing"))
            save_config(path, updated)
            loaded = load_config(path)
            self.assertEqual(loaded["activeProfile"], "iracing")
            self.assertEqual(len(profile_buttons(loaded, "iracing")), 8)


if __name__ == "__main__":
    unittest.main()
