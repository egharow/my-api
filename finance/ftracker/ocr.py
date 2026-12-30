"""Reading text from a picture with the text recognition that is built into Windows 10 and 11.

Nothing here saves anything: it only returns the words it saw and where they were. If recognition is not
available the caller falls back to typing the numbers while looking at the picture.
"""
import asyncio
import subprocess
import sys

PACKAGES = ["winrt-runtime", "winrt-Windows.Foundation", "winrt-Windows.Foundation.Collections", "winrt-Windows.Globalization",
            "winrt-Windows.Graphics.Imaging", "winrt-Windows.Media.Ocr", "winrt-Windows.Storage", "winrt-Windows.Storage.Streams"]


NO_HEBREW = ("Hebrew text recognition is not installed on this computer, so Hebrew names and shekel amounts are often misread. "
             "Check every number against the picture.")


def status() -> tuple[bool, str]:
    """(ready, what to tell the user)."""
    if sys.platform != "win32":
        return False, "Text recognition uses Windows, so on this computer you type the numbers while looking at the picture."
    try:
        from winrt.windows.media.ocr import OcrEngine  # noqa: F401
    except Exception:
        return False, "Not turned on yet."
    return True, "Ready."


def install() -> tuple[bool, str]:
    """One-time download of the small Windows helper packages into the app's own environment."""
    try:
        done = subprocess.run([sys.executable, "-m", "pip", "install", *PACKAGES], capture_output=True, text=True, timeout=600)
    except Exception as exc:
        return False, str(exc)
    return done.returncode == 0, (done.stdout + done.stderr)[-400:]


def _pick_engine():
    """The recognition engine to use and the language it reads: Hebrew when Windows has it, else English or your own languages."""
    from winrt.windows.globalization import Language
    from winrt.windows.media.ocr import OcrEngine
    engine, used = None, ""
    for tag in ("he", "he-IL", "en-US"):
        try:
            engine = OcrEngine.try_create_from_language(Language(tag))
        except Exception:
            engine = None
        if engine:
            used = tag
            break
    if engine is None:
        engine = OcrEngine.try_create_from_user_profile_languages()
        used = "your Windows languages"
    if engine is None:
        raise RuntimeError("Windows has no text recognition language installed")
    return engine, used


def _probe() -> str:
    """What Windows says about Hebrew recognition: the languages it offers and what happens when Hebrew is asked for, error text included."""
    from winrt.windows.globalization import Language
    from winrt.windows.media.ocr import OcrEngine
    try:
        offered = ", ".join(sorted(str(l.language_tag) for l in OcrEngine.available_recognizer_languages)) or "none"
    except Exception as exc:
        offered = f"unknown ({type(exc).__name__}: {exc})"
    checks = []
    for tag in ("he", "he-IL"):
        try:
            supported = OcrEngine.is_language_supported(Language(tag))
            started = OcrEngine.try_create_from_language(Language(tag)) is not None
            checks.append(f"{tag}: " + ("works" if started else ("listed but would not start" if supported else "not available")))
        except Exception as exc:
            checks.append(f"{tag}: error {type(exc).__name__}: {exc}")
    return f"Windows offers text recognition for: {offered}. Asking for Hebrew: " + "; ".join(checks) + "."


def engine_info() -> dict:
    """What text recognition would do right now, without reading a picture: ready, whether it reads Hebrew, in which language, and why not."""
    ok, why = status()
    if not ok:
        return {"ready": False, "hebrew": False, "language": None, "why": why}
    try:
        _engine, used = _pick_engine()
    except Exception as exc:
        return {"ready": False, "hebrew": False, "language": None, "why": f"Windows has no text recognition language installed ({exc})."}
    hebrew = used in ("he", "he-IL")
    detail = ""
    if not hebrew:
        try:
            detail = _probe()
        except Exception as exc:
            detail = f"Could not ask Windows about Hebrew ({type(exc).__name__}: {exc})."
    return {"ready": True, "hebrew": hebrew, "language": used, "why": "", "detail": detail}


async def _read(path: str) -> tuple[list[dict], str]:
    from winrt.windows.graphics.imaging import BitmapDecoder
    from winrt.windows.storage import FileAccessMode, StorageFile
    engine, used = _pick_engine()
    f = await StorageFile.get_file_from_path_async(path)
    stream = await f.open_async(FileAccessMode.READ)
    bitmap = await (await BitmapDecoder.create_async(stream)).get_software_bitmap_async()
    result = await engine.recognize_async(bitmap)
    words = []
    for line in result.lines:
        for w in line.words:
            r = w.bounding_rect
            words.append({"text": w.text, "x": float(r.x), "y": float(r.y), "w": float(r.width), "h": float(r.height)})
    return words, used


def read_words(path) -> tuple[list[dict] | None, str]:
    """(words, note). words is None when it could not be read, and note says why."""
    ok, why = status()
    if not ok:
        return None, why
    try:
        words, lang = asyncio.run(_read(str(path)))
    except Exception as exc:
        return None, f"The picture could not be read ({exc})."
    if not words:
        return None, "No text was found in the picture."
    note = "" if lang in ("he", "he-IL") else NO_HEBREW
    return words, note
