"""Pick up statements from a folder you choose (for example your Google Drive folder synced to this computer).

Files are copied into the app's inbox and imported like any dropped file. The original stays where it is.
A statement already imported is recognised by its content and skipped, so nothing is added twice.
"""
import json
import shutil
import sqlite3
import time
from datetime import date
from pathlib import Path

from . import importer, screens, screens_txns
from .parsers.detect import PARSERS_VERSION, Unrecognised, parse_file
from .config import Home

KEY = "watch_folder"
SEEN_KEY = "watch_seen"
RESULT_KEY = "watch_last_result"
SUPPORTED = {".xlsx", ".xls", ".pdf"}
SETTLE_SECONDS = 8            # a file still being synced from Drive is left alone for a moment
_last_scan = {"t": 0.0}


def get(conn: sqlite3.Connection) -> str | None:
    row = conn.execute("SELECT value FROM settings WHERE key = ?", (KEY,)).fetchone()
    return row[0] if row and row[0] else None


def set_folder(conn: sqlite3.Connection, home: Home, raw: str) -> str:
    path = Path(raw.strip().strip('"')).expanduser()
    if not path.is_dir():
        raise ValueError("That folder was not found. Paste the full path, for example G:\\My Drive\\Statements")
    resolved = path.resolve()
    if home.root.resolve() in (resolved, *resolved.parents):
        raise ValueError("Choose a folder outside the app's own data folder.")
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (KEY, str(resolved)))
    conn.commit()
    return str(resolved)


def downloads_folder() -> Path | None:
    p = Path.home() / "Downloads"
    return p if p.is_dir() else None


def _is_downloads(root: Path) -> bool:
    d = downloads_folder()
    try:
        return d is not None and root.resolve() == d.resolve()
    except OSError:
        return False


MAX_DOWNLOAD_AGE_DAYS = 60            # in a Downloads folder, only recent files are looked at
MAX_DOWNLOAD_BYTES = 30_000_000


def clear(conn: sqlite3.Connection) -> None:
    conn.execute("DELETE FROM settings WHERE key IN (?, ?)", (KEY, SEEN_KEY))
    conn.commit()


def last_result(conn: sqlite3.Connection) -> str:
    row = conn.execute("SELECT value FROM settings WHERE key = ?", (RESULT_KEY,)).fetchone()
    return row[0] if row else ""


def _seen(conn) -> set[str]:
    """Files already looked at. After a reader is added or improved the list is forgotten, so earlier rejects are retried."""
    row = conn.execute("SELECT value FROM settings WHERE key = ?", (SEEN_KEY,)).fetchone()
    if not row:
        return set()
    data = json.loads(row[0])
    if isinstance(data, dict) and data.get("v") == PARSERS_VERSION:
        return set(data.get("hashes", []))
    return set()


def scan(conn: sqlite3.Connection, home: Home, today: date | None = None, force: bool = False) -> str:
    """Import new statements from the watched folder. Returns a short message ('' when nothing happened)."""
    folder = get(conn)
    if not folder:
        return ""
    if not force and time.time() - _last_scan["t"] < 20:
        return ""
    _last_scan["t"] = time.time()
    root = Path(folder)
    if not root.is_dir():
        msg = f"The watched folder {folder} is not available right now (is Google Drive running?)."
        _save(conn, msg)
        return msg
    seen = set() if force else _seen(conn)       # "Check it now" tries everything not yet imported
    fresh: list[Path] = []
    pictures = 0
    autos: list[str] = []
    stats = {"files": 0, "known": 0, "syncing": 0, "other": 0}
    downloads = _is_downloads(root)           # a Downloads folder holds everything: only real statements are taken
    for p in sorted(root.iterdir()):
        try:
            if not p.is_file() or p.name.startswith(("~$", ".")):
                continue
            if downloads and p.suffix.lower() in screens.IMAGE_EXT:
                continue                                                   # not every picture in Downloads is a balance screenshot
            if downloads and (time.time() - p.stat().st_mtime > MAX_DOWNLOAD_AGE_DAYS * 86400 or p.stat().st_size > MAX_DOWNLOAD_BYTES):
                continue
            if p.suffix.lower() in screens.IMAGE_EXT:                      # a screenshot of your balances: read when you open it
                if time.time() - p.stat().st_mtime >= SETTLE_SECONDS and screens.safe_name(p.name) and p.stat().st_size <= screens.MAX_BYTES:
                    try:
                        if screens.pick_up(conn, home, p):
                            fresh_name = (screens.waiting_names(home) or [""])[0]
                            auto = screens_txns.try_auto(conn, home, fresh_name, today or date.today()) if fresh_name else None
                            if auto:
                                autos.append(auto)
                            else:
                                pictures += 1
                    except (OSError, ValueError):
                        pass
                continue
            if p.suffix.lower() not in SUPPORTED:
                stats["other"] += 1
                continue
            stats["files"] += 1
            if time.time() - p.stat().st_mtime < SETTLE_SECONDS:
                stats["syncing"] += 1
                continue
            digest = importer.sha256(p)
            if digest in seen or conn.execute("SELECT 1 FROM source_files WHERE sha256 = ?", (digest,)).fetchone():
                stats["known"] += 1
                continue
            if downloads:
                try:
                    parse_file(p)                                          # read in place: other files are never copied into the app
                except Unrecognised:
                    seen.add(digest)
                    stats["other"] += 1
                    continue
            fresh.append(p)
            seen.add(digest)
        except OSError:                                    # a file Windows will not let us open right now (open in Excel, still downloading)
            stats["locked"] = stats.get("locked", 0) + 1

    pic_msg = "; ".join(autos + ([f"{pictures} screenshot(s) ready to check"] if pictures else []))
    if downloads and not fresh:
        conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (SEEN_KEY, json.dumps({"v": PARSERS_VERSION, "hashes": sorted(seen)})))
        conn.commit()                                                      # other downloads are not read again on every look
    if not fresh:
        if pic_msg:
            _save(conn, pic_msg)
            return pic_msg
        if not force:
            return ""
        parts = [f"{stats['files']} statement file(s) in the folder", f"{stats['known']} already imported"]
        if stats["syncing"]:
            parts.append(f"{stats['syncing']} still syncing")
        if stats["other"]:
            parts.append(f"{stats['other']} other file(s) ignored")
        if stats.get("locked"):
            parts.append(f"{stats['locked']} could not be opened right now (close it in Excel or wait for Drive to finish, then try again)")
        return "Nothing new: " + ", ".join(parts) + "."
    home.inbox.mkdir(parents=True, exist_ok=True)
    for p in fresh:
        dest = home.inbox / p.name
        n = 1
        while dest.exists():
            dest = home.inbox / f"{p.stem}-{n}{p.suffix}"
            n += 1
        try:
            shutil.copy2(p, dest)
        except OSError:
            continue
    report = importer.import_inbox(home, conn, today or date.today())
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (SEEN_KEY, json.dumps({"v": PARSERS_VERSION, "hashes": sorted(seen)})))
    imported = report.imported
    bad = [f for f in report.files if f.status == "unrecognised"]
    msg = f"{len(imported)} new statement(s) imported from your folder"
    if bad:
        msg += f"; {len(bad)} not recognised ({', '.join(f.name for f in bad[:3])})"
    if pic_msg:
        msg += "; " + pic_msg
    _save(conn, msg)
    return msg


def _save(conn, msg: str) -> None:
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (RESULT_KEY, f"{msg} · {time.strftime('%Y-%m-%d %H:%M')}"))
    conn.commit()
