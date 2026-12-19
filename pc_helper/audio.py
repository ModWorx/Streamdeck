import ctypes
import uuid

FUNCTION_FACTORY = getattr(ctypes, "WINFUNCTYPE", ctypes.CFUNCTYPE)
HRESULT = ctypes.c_int32
BOOL = ctypes.c_int
DWORD = ctypes.c_uint32
CLSCTX_ALL = 23
COINIT_APARTMENTTHREADED = 2


class AudioError(RuntimeError):
    pass


class GUID(ctypes.Structure):
    _fields_ = [
        ("Data1", ctypes.c_uint32),
        ("Data2", ctypes.c_uint16),
        ("Data3", ctypes.c_uint16),
        ("Data4", ctypes.c_ubyte * 8),
    ]


def _guid(value):
    parsed = uuid.UUID(value)
    return GUID(
        parsed.time_low,
        parsed.time_mid,
        parsed.time_hi_version,
        (ctypes.c_ubyte * 8)(*parsed.bytes[8:]),
    )


CLSID_MMDEVICE_ENUMERATOR = _guid("BCDE0395-E52F-467C-8E3D-C4579291692E")
IID_IMMDEVICE_ENUMERATOR = _guid("A95664D2-9614-4F35-A746-DE8DB63617E6")
IID_IAUDIOENDPOINTVOLUME = _guid("5CDF2C82-841E-4546-9722-0CF74078229A")

RELEASE = FUNCTION_FACTORY(ctypes.c_uint32, ctypes.c_void_p)
GET_DEFAULT_AUDIO_ENDPOINT = FUNCTION_FACTORY(
    HRESULT,
    ctypes.c_void_p,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.POINTER(ctypes.c_void_p),
)
ACTIVATE = FUNCTION_FACTORY(
    HRESULT,
    ctypes.c_void_p,
    ctypes.POINTER(GUID),
    DWORD,
    ctypes.c_void_p,
    ctypes.POINTER(ctypes.c_void_p),
)
GET_MUTE = FUNCTION_FACTORY(HRESULT, ctypes.c_void_p, ctypes.POINTER(BOOL))


def _method(instance, index, prototype):
    vtable = ctypes.cast(instance, ctypes.POINTER(ctypes.c_void_p)).contents.value
    address = ctypes.cast(vtable, ctypes.POINTER(ctypes.c_void_p))[index]
    if not address:
        raise AudioError("De Windows audio-interface is niet beschikbaar.")
    return prototype(address)


def _release(instance):
    if instance and instance.value:
        _method(instance, 2, RELEASE)(instance)


def _check(result, operation):
    if result < 0:
        raise AudioError(f"{operation} is mislukt (HRESULT 0x{result & 0xFFFFFFFF:08X}).")


def read_volume_muted():
    ole32 = ctypes.WinDLL("ole32", use_last_error=True)
    ole32.CoInitializeEx.restype = HRESULT
    ole32.CoInitializeEx.argtypes = [ctypes.c_void_p, DWORD]
    ole32.CoCreateInstance.restype = HRESULT
    ole32.CoCreateInstance.argtypes = [
        ctypes.POINTER(GUID),
        ctypes.c_void_p,
        DWORD,
        ctypes.POINTER(GUID),
        ctypes.POINTER(ctypes.c_void_p),
    ]
    ole32.CoUninitialize.restype = None
    ole32.CoUninitialize.argtypes = []
    initialized = False
    enumerator = ctypes.c_void_p()
    device = ctypes.c_void_p()
    endpoint = ctypes.c_void_p()
    try:
        _check(ole32.CoInitializeEx(None, COINIT_APARTMENTTHREADED), "COM initialiseren")
        initialized = True
        _check(
            ole32.CoCreateInstance(
                ctypes.byref(CLSID_MMDEVICE_ENUMERATOR),
                None,
                CLSCTX_ALL,
                ctypes.byref(IID_IMMDEVICE_ENUMERATOR),
                ctypes.byref(enumerator),
            ),
            "De audio-apparaat enumerator openen",
        )
        get_default = _method(enumerator, 4, GET_DEFAULT_AUDIO_ENDPOINT)
        _check(get_default(enumerator, 0, 1, ctypes.byref(device)), "Het standaard audio-apparaat openen")
        activate = _method(device, 3, ACTIVATE)
        _check(
            activate(
                device,
                ctypes.byref(IID_IAUDIOENDPOINTVOLUME),
                CLSCTX_ALL,
                None,
                ctypes.byref(endpoint),
            ),
            "De volume-interface openen",
        )
        muted = BOOL()
        get_mute = _method(endpoint, 15, GET_MUTE)
        _check(get_mute(endpoint, ctypes.byref(muted)), "De volumestatus lezen")
        return bool(muted.value)
    finally:
        for instance in (endpoint, device, enumerator):
            try:
                _release(instance)
            except Exception:
                pass
        if initialized:
            ole32.CoUninitialize()
