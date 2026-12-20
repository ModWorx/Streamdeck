MODIFIER_KEYS = frozenset({"ctrl", "shift", "alt", "win"})

KEY_CODES = {
    "ctrl": 0x11,
    "shift": 0x10,
    "alt": 0x12,
    "win": 0x5B,
    "backspace": 0x08,
    "tab": 0x09,
    "enter": 0x0D,
    "esc": 0x1B,
    "space": 0x20,
    "delete": 0x2E,
    "left": 0x25,
    "up": 0x26,
    "right": 0x27,
    "down": 0x28,
    "printscreen": 0x2C,
    "=": 0xBB,
    "-": 0xBD,
    "volume_mute": 0xAD,
    "volume_down": 0xAE,
    "volume_up": 0xAF,
    "media_next": 0xB0,
    "media_previous": 0xB1,
    "media_stop": 0xB2,
    "media_play_pause": 0xB3,
}

for letter in "abcdefghijklmnopqrstuvwxyz":
    KEY_CODES[letter] = ord(letter.upper())

for digit in "0123456789":
    KEY_CODES[digit] = ord(digit)

for number in range(10):
    KEY_CODES[f"numpad{number}"] = 0x60 + number

for number in range(1, 25):
    KEY_CODES[f"f{number}"] = 0x70 + number - 1


def key_code(name):
    try:
        return KEY_CODES[name]
    except KeyError as error:
        raise ValueError(f"Onbekende toets: {name}") from error


def validate_hotkey(keys):
    if not isinstance(keys, list) or not 1 <= len(keys) <= 4:
        raise ValueError("Een hotkey heeft 1 tot 4 toetsen nodig.")
    if any(not isinstance(key, str) for key in keys):
        raise ValueError("Elke toets moet tekst zijn.")
    normalized = [key.lower() for key in keys]
    if len(set(normalized)) != len(normalized):
        raise ValueError("Een hotkey mag geen dubbele toetsen bevatten.")
    if normalized[-1] in MODIFIER_KEYS:
        raise ValueError("De laatste toets van een hotkey kan geen modifier zijn.")
    if any(key not in MODIFIER_KEYS for key in normalized[:-1]):
        raise ValueError("Alleen modifiers mogen vóór de laatste toets staan.")
    for key in normalized:
        key_code(key)
    return normalized
