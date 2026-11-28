"""Leftovers of the removed "Fetch cards" feature: saved card logins and the scraper, kept in your Windows profile
(AppData\\Local\\FinanceTracker), outside the app folder. One button removes them."""
import os
import secrets
import shutil
import sys
from pathlib import Path

FILES = ("card-logins.bin", "card-fetch-status.json")
FOLDER = "scraper"


def base_dir() -> Path:
    override = os.environ.get("FTRACKER_SECRETS_DIR")
    if override:
        return Path(override)
    if sys.platform == "win32":
        return Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local") / "FinanceTracker"
    return Path.home() / ".local" / "share" / "FinanceTracker"


def found() -> list[Path]:
    b = base_dir()
    out = [b / n for n in FILES if (b / n).is_file()]
    if (b / FOLDER).is_dir():
        out.append(b / FOLDER)
    return out


def remove() -> tuple[int, int]:
    """Deletes the saved logins (overwritten first) and the scraper folder. Returns (removed, could not remove)."""
    removed = failed = 0
    for p in found():
        try:
            if p.is_file():
                try:
                    p.write_bytes(secrets.token_bytes(max(p.stat().st_size, 64)))
                except OSError:
                    pass
                p.unlink()
            else:
                shutil.rmtree(p, ignore_errors=True)
                if p.exists():
                    raise OSError("not fully removed")
            removed += 1
        except OSError:
            failed += 1
    try:
        base_dir().rmdir()                       # only when nothing is left in it
    except OSError:
        pass
    return removed, failed
