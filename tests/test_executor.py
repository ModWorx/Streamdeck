import unittest

from pc_helper.executor import ActionError, WindowsExecutor


class FakeUser32:
    def __init__(self):
        self.calls = []

    def keybd_event(self, code, scan, flags, extra):
        self.calls.append((code, scan, flags, extra))


class ExecutorTests(unittest.TestCase):
    def test_hotkey_presses_and_releases_in_order(self):
        user32 = FakeUser32()
        executor = WindowsExecutor(platform_name="nt", user32=user32, sleep=lambda _: None)
        executor.execute({"type": "hotkey", "keys": ["ctrl", "shift", "m"]})
        self.assertEqual(
            [(call[0], call[2]) for call in user32.calls],
            [
                (0x11, 0),
                (0x10, 0),
                (0x4D, 0),
                (0x4D, 2),
                (0x10, 2),
                (0x11, 2),
            ],
        )

    def test_media_key_uses_windows_virtual_key(self):
        user32 = FakeUser32()
        executor = WindowsExecutor(platform_name="nt", user32=user32, sleep=lambda _: None)
        executor.execute({"type": "hotkey", "keys": ["volume_up"]})
        self.assertEqual([(call[0], call[2]) for call in user32.calls], [(0xAF, 0), (0xAF, 2)])

    def test_simracing_keys_use_windows_virtual_key(self):
        for key, expected in (("=", 0xBB), ("-", 0xBD), ("numpad7", 0x67)):
            with self.subTest(key=key):
                user32 = FakeUser32()
                executor = WindowsExecutor(platform_name="nt", user32=user32, sleep=lambda _: None)
                executor.execute({"type": "hotkey", "keys": [key]})
                self.assertEqual([(call[0], call[2]) for call in user32.calls], [(expected, 0), (expected, 2)])

    def test_volume_state_uses_reader(self):
        executor = WindowsExecutor(platform_name="nt", volume_reader=lambda: True)
        self.assertEqual(executor.get_state(), {"volumeMuted": True})

    def test_missing_volume_state_remains_unknown(self):
        executor = WindowsExecutor(platform_name="nt", volume_reader=lambda: None)
        self.assertEqual(executor.get_state(), {"volumeMuted": None})

    def test_non_windows_volume_state_is_unknown(self):
        executor = WindowsExecutor(platform_name="posix", volume_reader=lambda: True)
        self.assertEqual(executor.get_state(), {"volumeMuted": None})

    def test_non_windows_system_refuses_actions(self):
        executor = WindowsExecutor(platform_name="posix")
        with self.assertRaises(ActionError):
            executor.execute({"type": "hotkey", "keys": ["volume_up"]})

    def test_url_uses_windows_shell_open(self):
        opened = []
        executor = WindowsExecutor(platform_name="nt", start_file=opened.append)
        executor.execute({"type": "url", "url": "https://example.com"})
        self.assertEqual(opened, ["https://example.com"])

    def test_app_uses_argument_list_without_shell(self):
        calls = []

        def start(command, shell):
            calls.append((command, shell))

        executor = WindowsExecutor(platform_name="nt", process_starter=start)
        executor.execute({"type": "app", "path": "C:\\Apps\\app.exe", "args": ["--safe"]})
        self.assertEqual(calls, [(["C:\\Apps\\app.exe", "--safe"], False)])


if __name__ == "__main__":
    unittest.main()
