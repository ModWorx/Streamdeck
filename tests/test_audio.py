import ctypes
import unittest
import uuid

from pc_helper.audio import AudioError, _check, _guid


class AudioTests(unittest.TestCase):
    def test_guid_uses_windows_byte_layout(self):
        value = "BCDE0395-E52F-467C-8E3D-C4579291692E"
        guid = _guid(value)
        actual = ctypes.string_at(ctypes.byref(guid), ctypes.sizeof(guid))
        self.assertEqual(actual, uuid.UUID(value).bytes_le)

    def test_failed_hresult_raises_audio_error(self):
        with self.assertRaises(AudioError):
            _check(-1, "Test")

    def test_success_hresult_is_accepted(self):
        _check(0, "Test")
        _check(1, "Test")


if __name__ == "__main__":
    unittest.main()
