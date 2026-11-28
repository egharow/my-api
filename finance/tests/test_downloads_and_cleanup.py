import os
import time
from datetime import date

import pytest

from ftracker import accounts, importer, leftovers, watchfolder
from ftracker.parsers.detect import Unrecognised
from ftracker.web import App
from .helpers import card_file
from .test_web import get, post, text


def _age(path, seconds=60):
    t = time.time() - seconds
    os.utime(path, (t, t))


@pytest.fixture
def fake_home(tmp_path, monkeypatch):
    h = tmp_path / "winhome"
    (h / "Downloads").mkdir(parents=True)
    monkeypatch.setattr(watchfolder.Path, "home", classmethod(lambda cls: h))
    watchfolder._last_scan["t"] = 0.0
    return h


@pytest.fixture
def app(home, conn):
    accounts.add_owner(conn, "Ely")
    conn.commit()
    return App(home, today="2026-10-05")


def test_downloads_folder_only_takes_real_statements(home, conn, monkeypatch, fake_home):
    dl = fake_home / "Downloads"
    real, other, picture = dl / "statement.xlsx", dl / "invoice.pdf", dl / "photo.png"
    real.write_bytes(b"real"); other.write_bytes(b"invoice"); picture.write_bytes(b"png")
    old = dl / "old.xlsx"; old.write_bytes(b"old")
    for f in (real, other, picture):
        _age(f)
    _age(old, 90 * 86400)
    parsed = {"statement.xlsx": card_file(issuer="isracard", last4="6097")}

    def reader(path):
        if path.name.replace("-1", "") not in parsed:
            raise Unrecognised("not a statement")
        return parsed[path.name.replace("-1", "")]
    monkeypatch.setattr(watchfolder, "parse_file", reader)
    monkeypatch.setattr(importer, "parse_file", reader)
    watchfolder.set_folder(conn, home, str(dl))
    msg = watchfolder.scan(conn, home, date(2026, 10, 5), force=True)
    assert "1 new statement(s) imported" in msg
    assert not [p for p in home.inbox.iterdir() if p.is_file()]                      # nothing else was copied in
    assert not any(home.unrecognised.glob("*")) if home.unrecognised.exists() else True
    assert other.exists() and picture.exists() and real.exists() and old.exists()   # originals are never touched
    # a second look reads nothing again and imports nothing twice
    watchfolder._last_scan["t"] = 0.0
    assert "1 new" not in watchfolder.scan(conn, home, date(2026, 10, 5), force=True)


def test_the_upload_page_offers_downloads_and_the_button_sets_it(app, home, fake_home):
    assert "Use my Downloads folder" in text(get(app, "/upload"))
    res = post(app, "/watch/downloads", {})
    assert res.status == 303
    page = text(get(app, "/upload"))
    assert "Watching your Downloads folder" in page and "Use my Downloads folder" not in page


def test_no_downloads_folder_says_so(app, tmp_path, monkeypatch):
    monkeypatch.setattr(watchfolder.Path, "home", classmethod(lambda cls: tmp_path / "nobody"))
    assert "Use my Downloads folder" not in text(get(app, "/upload"))
    res = post(app, "/watch/downloads", {})
    assert "err" in dict(res.headers)["Set-Cookie"]


def test_the_scraping_pages_are_gone(app):
    assert get(app, "/cards").status == 404
    assert "Fetch cards" not in text(get(app, "/"))
    assert post(app, "/cards/fetch", {}).status == 404


def test_leftovers_are_offered_for_removal_and_removed(app, tmp_path, monkeypatch):
    secrets_dir = tmp_path / "profile" / "FinanceTracker"
    (secrets_dir / "scraper" / "node_modules" / "x").mkdir(parents=True)
    (secrets_dir / "scraper" / "node_modules" / "x" / "index.js").write_text("x")
    (secrets_dir / "card-logins.bin").write_bytes(b"encrypted logins")
    (secrets_dir / "card-fetch-status.json").write_text("{}")
    keep = secrets_dir / "something-else.txt"
    keep.write_text("not ours")
    monkeypatch.setenv("FTRACKER_SECRETS_DIR", str(secrets_dir))
    assert len(leftovers.found()) == 3
    page = text(get(app, "/"))
    assert "Card fetching was removed" in page and "Remove them now" in page
    res = post(app, "/cleanup/scraper", {})
    assert res.status == 303
    assert leftovers.found() == []
    assert not (secrets_dir / "scraper").exists() and not (secrets_dir / "card-logins.bin").exists()
    assert keep.exists()                                                             # only the known items are removed
    assert "Card fetching was removed" not in text(get(app, "/"))


def test_nothing_is_shown_when_there_are_no_leftovers(app, tmp_path, monkeypatch):
    monkeypatch.setenv("FTRACKER_SECRETS_DIR", str(tmp_path / "empty"))
    assert "Card fetching was removed" not in text(get(app, "/"))
    assert leftovers.remove() == (0, 0)
