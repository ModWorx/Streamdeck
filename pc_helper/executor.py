import ctypes
import os
import subprocess
import time

from .keys import key_code


class ActionError(RuntimeError):
    pass


class WindowsExecutor:
    def __init__(self, platform_name=None, user32=None, sleep=None, start_file=None, process_starter=None):
        self.platform = platform_name or os.name
        self.user32 = user32
        self.sleep = sleep or time.sleep
        self.start_file = start_file
        self.process_starter = process_starter or subprocess.Popen

    def execute(self, action):
        if self.platform != "nt":
            raise ActionError("Acties kunnen alleen op Windows worden uitgevoerd.")
        action_type = action.get("type")
        if action_type == "hotkey":
            self._hotkey(action["keys"])
        elif action_type == "url":
            starter = self.start_file or os.startfile
            starter(action["url"])
        elif action_type == "app":
            self.process_starter([action["path"], *action.get("args", [])], shell=False)
        else:
            raise ActionError("Onbekend aktietype.")

    def _hotkey(self, keys):
        if self.user32 is None:
            self.user32 = ctypes.WinDLL("user32", use_last_error=True)
        codes = [key_code(key) for key in keys]
        try:
            for code in codes:
                self.user32.keybd_event(code, 0, 0, 0)
                self.sleep(0.04)
        finally:
            for code in reversed(codes):
                self.user32.keybd_event(code, 0, 2, 0)
                self.sleep(0.02)
