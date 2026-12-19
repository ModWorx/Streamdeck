import copy
import json
import tempfile
import unittest
from pathlib import Path

from pc_helper.config import ConfigError, ensure_config, load_config, public_buttons, validate_config

ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = ROOT / "config.example.json"


class ConfigTests(unittest.TestCase):
    def setUp(self):
        self.config = load_config(EXAMPLE)

    def test_example_is_valid_and_has_six_buttons(self):
        self.assertEqual(self.config["version"], 1)
        self.assertEqual(len(self.config["buttons"]), 6)

    def test_public_buttons_hide_action_details(self):
        buttons = public_buttons(self.config)
        self.assertEqual(buttons[0]["id"], "discord-mute")
        self.assertNotIn("action", buttons[0])
        self.assertEqual(set(buttons[0]), {"id", "label", "icon", "color", "repeat", "state"})
        self.assertFalse(buttons[0]["repeat"])
        self.assertIsNone(buttons[0]["state"])
        self.assertTrue(buttons[2]["repeat"])
        self.assertEqual(buttons[1]["state"], "volumeMuted")

    def test_invalid_repeat_is_rejected(self):
        data = copy.deepcopy(self.config)
        data["buttons"][0]["repeat"] = "yes"
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_invalid_state_is_rejected(self):
        data = copy.deepcopy(self.config)
        data["buttons"][0]["state"] = "discordMuted"
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_duplicate_ids_are_rejected(self):
        data = copy.deepcopy(self.config)
        data["buttons"][1]["id"] = data["buttons"][0]["id"]
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_invalid_color_is_rejected(self):
        data = copy.deepcopy(self.config)
        data["buttons"][0]["color"] = "#ffffff"
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_invalid_hotkey_is_rejected(self):
        data = copy.deepcopy(self.config)
        data["buttons"][0]["action"]["keys"] = ["ctrl", "not-a-key"]
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_modifier_cannot_be_last_key(self):
        data = copy.deepcopy(self.config)
        data["buttons"][0]["action"]["keys"] = ["m", "ctrl"]
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_unsafe_urls_are_rejected(self):
        for url in ["javascript:alert(1)", "file:///C:/Windows/win.ini", "https://user:secret@example.com"]:
            with self.subTest(url=url):
                data = copy.deepcopy(self.config)
                data["buttons"][0]["action"] = {"type": "url", "url": url}
                with self.assertRaises(ConfigError):
                    validate_config(data)

    def test_relative_app_path_is_rejected(self):
        data = copy.deepcopy(self.config)
        data["buttons"][0]["action"] = {"type": "app", "path": "firefox.exe"}
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_unknown_action_type_is_rejected(self):
        data = copy.deepcopy(self.config)
        data["buttons"][0]["action"] = {"type": "command", "value": "calc"}
        with self.assertRaises(ConfigError):
            validate_config(data)

    def test_ensure_config_copies_example_once(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "nested" / "config.json"
            created = ensure_config(path, EXAMPLE)
            self.assertTrue(path.is_file())
            self.assertEqual(len(created["buttons"]), 6)
            path.write_text(json.dumps({"version": 1, "buttons": []}), encoding="utf-8")
            with self.assertRaises(ConfigError):
                ensure_config(path, EXAMPLE)


if __name__ == "__main__":
    unittest.main()
