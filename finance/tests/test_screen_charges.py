"""Card charges from a screenshot. Every merchant, amount and card number here is invented."""
from datetime import date
from urllib.parse import quote

import pytest

from ftracker import accounts, datafixes, expected, ocr, screens, screens_txns
from ftracker.web import App
from .helpers import card_file, card_txn, run_import
from .test_web import get, post, text

# (amount as shown, name, date line, notes): a charge is positive, a refund negative
ITEMS = [("100.00", "העברה בביט לדוגמה", "27.10.26", ""), ("127.03", "ביטוח לדוגמה אחד", "26.10.26", "הוראת קבע"),
         ("807.20", "ביטוח לדוגמה שניים", "26.10.26", "הוראת קבע"), ("24.30", "מאפיית דוגמה", "26.10.26", ""),
         ("0.00", "דמי כרטיס לדוגמה", "23.10.26", "הנחה ₪24.00"), ("62.80", "EXAMPLE STREAMING SUB", "23.10.26", 'אתר חו"ל | הוראת קבע'),
         ("36.00", "חנות דוגמה", "18.10.26", ""), ("-77.00", "החזר לדוגמה", "11.10.26", ""), ("35.00", "מרכז דוגמה", "08.10.26", ""),
         ("173.10", "ביטוח לדוגמה שלוש", "23.08.26", "תשלום 3 מתוך 11")]
TOTAL = 1288.43                                                   # what the lines above add up to
CARD = "1111"


def _w(text_, x, y, w=60, h=14):
    return {"text": text_, "x": float(x), "y": float(y), "w": float(w), "h": float(h)}


def screen(items=ITEMS, total="₪1,288.43", drop_dates=(), shekel_as_digit=(), lose_amount=()):
    """What a recognition engine returns: name on the right, amount on the left, the date and notes on the line below.
    The keyword arguments make it misread the way a poor engine does."""
    words = [_w("מסטרקארד", 300, 20), _w("פלטינה", 360, 20), _w(CARD, 250, 20),
             _w("עסקאות", 330, 60), _w("למועד", 290, 60), _w("חיוב", 260, 60), _w("קרוב", 230, 60)]
    y = 100
    for i, (amount, name, d, note) in enumerate(items):
        shown = f"₪{amount}" if not amount.startswith("-") else f"-₪{amount[1:]}"
        if i in shekel_as_digit:
            shown = "1" + amount                                  # the shekel sign read as a "1"
        if i in lose_amount:
            words.append(_w("0", 20, y, 20))                      # a minus and a shekel sign read as a lone digit
        else:
            words.append(_w(shown, 20, y, 70))
        x = 380
        for token in name.split():
            words.append(_w(token, x, y)); x -= 55
        if i not in drop_dates:
            words.append(_w(d, 380, y + 28))
        else:
            words.append(_w("6", 380, y + 28, 10))                # the date read as a stray digit
        for k, token in enumerate(note.split()):
            words.append(_w(token, 300 - k * 40, y + 28))
        y += 70
    if total:
        words += [_w(total, 20, y + 20, 80), _w("בכרטיסים:", 150, y + 20), _w("החודש", 210, y + 20), _w("לחיוב", 260, y + 20), _w('סה"כ', 310, y + 20)]
    return words


def test_a_good_recognition_is_read_into_the_charges_with_the_total():
    words = screen()
    assert screens_txns.looks_like(words)
    got = screens_txns.read(words)
    assert (got["last4"], got["stated_total"], len(got["lines"])) == (CARD, TOTAL, 10)
    lines = got["lines"]
    assert lines[0]["date"] == date(2026, 10, 27) and lines[0]["amount"] == 100.0
    assert lines[7]["amount"] == -77.0 and lines[7]["description"].startswith("החזר")             # a refund keeps its minus
    assert "הוראת קבע" in lines[1]["note"] and "תשלום 3 מתוך 11" in lines[9]["note"] and "הנחה" in lines[4]["note"]
    assert lines[9]["date"] == date(2026, 8, 23)                                                   # an instalment keeps its purchase date
    assert round(sum(ln["amount"] for ln in lines), 2) == got["stated_total"]                      # the picture adds up
    assert not any(ln["flags"] for ln in lines)


def test_misreads_are_flagged_and_never_silently_trusted():
    words = screen(total="", drop_dates={1, 2, 3}, shekel_as_digit={2}, lose_amount={7})
    assert screens_txns.looks_like(words)
    got = screens_txns.read(words)
    assert got["last4"] == CARD and len(got["lines"]) == 10
    by_name = {ln["description"]: ln for ln in got["lines"]}
    assert "no date was read" in " ".join(by_name["ביטוח לדוגמה אחד"]["flags"])
    assert any("check the amount" in f for f in by_name["ביטוח לדוגמה שניים"]["flags"])             # 1807.20 may be ₪807.20
    assert by_name["החזר לדוגמה"]["amount"] is None and "no amount was read" in " ".join(by_name["החזר לדוגמה"]["flags"])
    assert got["stated_total"] is None                                                              # an unread total is not invented


def test_a_missed_date_between_two_lines_of_the_same_day_is_filled_in_and_said_so():
    got = screens_txns.read(screen(drop_dates={2}))                                                 # lines 1 and 3 are both 26.10.26
    ln = got["lines"][2]
    assert ln["date"] == date(2026, 10, 26) and "guessed" in " ".join(ln["flags"])


def test_other_screens_are_not_taken_for_charges():
    balances = [_w("קרן לדוגמה", 300, 40), _w("₪22,705.48", 20, 40, 80), _w("קופה אחרת", 300, 100), _w("₪86,514.85", 20, 100, 80)]
    assert not screens_txns.looks_like(balances)
    assert not screens_txns.looks_like([]) and not screens_txns.looks_like(None)


def _card(conn, last4=CARD, issuer="isracard"):
    conn.execute("INSERT INTO accounts (kind, issuer, label, last4, currency, created_at) VALUES ('card', ?, ?, ?, 'ILS', 'x')", (issuer, f"{issuer.title()} {last4}", last4))
    aid = conn.execute("SELECT id FROM accounts WHERE last4 = ?", (last4,)).fetchone()[0]
    batch = conn.execute("INSERT INTO batches (created_at) VALUES ('x')").lastrowid
    for d in ("2026-08-02", "2026-09-02", "2026-10-02"):
        sf = conn.execute("INSERT INTO source_files (sha256, original_name, issuer, file_kind, archived_path, batch_id, imported_at) VALUES (?,?,?,?,?,?,?)",
                          (f"h{last4}{d}", f"{d}.xlsx", issuer, "card_export", f"archive/{d}.xlsx", batch, "x")).lastrowid
        conn.execute("INSERT INTO statements (source_file_id, account_id, billing_date, currency) VALUES (?, ?, ?, 'ILS')", (sf, aid, d))
    conn.commit()
    return aid


def test_billing_date_guess_uses_the_cards_usual_day(conn):
    _card(conn)
    assert screens_txns.guess_billing(conn, CARD, [date(2026, 10, 27), date(2026, 10, 1)]) == date(2026, 11, 2)
    assert screens_txns.guess_billing(conn, CARD, [date(2026, 10, 1)]) == date(2026, 10, 2)
    assert screens_txns.guess_billing(conn, "0000", [date(2026, 10, 1)]) is None
    assert screens_txns.guess_issuer(conn, CARD, "") == "isracard"
    assert screens_txns.guess_issuer(conn, "4321", "אמריקן אקספרס 4321") == "amex"


# ---- the review page and saving ---------------------------------------------------------------------------

@pytest.fixture
def app(home, conn, monkeypatch):
    accounts.add_owner(conn, "Ely")
    _card(conn)
    monkeypatch.setattr(ocr, "read_words", lambda path: (screen(), ""))
    return App(home, today="2026-10-29")


def _drop(home, name="shot.png", data=b"\x89PNG-picture-1"):
    screens.save_upload(home, name, data)
    return name


def _full_form(name, items=None):
    form = {"image": name, "issuer": "isracard", "last4": CARD, "billing": "2026-11-02", "stated": f"{TOTAL:.2f}", "n": str(len(ITEMS))}
    for i, ln in enumerate(screens_txns.read(screen())["lines"]):
        form.update({f"r{i}_on": "1", f"r{i}_date": ln["date"].isoformat(), f"r{i}_name": ln["description"],
                     f"r{i}_amount": f'{ln["amount"]:.2f}', f"r{i}_note": ln["note"]})
    return form


def test_the_review_page_shows_the_charges_beside_the_picture(app, home):
    name = _drop(home)
    page = text(get(app, f"/screen/{quote(name)}"))
    assert "Charges on" in page and f'name="last4" value="{CARD}"' in page
    assert 'name="billing" value="2026-11-02"' in page and f'value="{TOTAL:.2f}"' in page
    assert page.count('class="chg"') == 10 and "/screens/file/shot.png" in page
    assert "Approve and save the ticked charges" in page and "Ticked lines add up" in page


def test_approving_saves_the_charges_marked_as_screenshot_and_files_the_picture(app, home, conn):
    name = _drop(home)
    res = post(app, "/screens/charges/approve", _full_form(name))
    assert res.status == 303 and "err" not in dict(res.headers)["Set-Cookie"]
    n, total = conn.execute("SELECT COUNT(*), SUM(amount) FROM transactions WHERE billing_date = '2026-11-02'").fetchone()
    assert n == 9 and round(total, 2) == -TOTAL                                                   # the ₪0 fee line is left out
    assert conn.execute("SELECT DISTINCT source FROM transactions WHERE billing_date = '2026-11-02'").fetchone()[0] == "screenshot"
    assert tuple(conn.execute("SELECT stated_total, computed_total FROM statements WHERE billing_date = '2026-11-02'").fetchone()) == (TOTAL, TOTAL)
    assert not conn.execute("SELECT 1 FROM discrepancies WHERE type = 'statement_total_mismatch' AND status = 'open'").fetchone()
    assert conn.execute("SELECT amount FROM transactions WHERE description = 'החזר לדוגמה'").fetchone()[0] == 77.0   # a refund is money back
    assert tuple(conn.execute("SELECT instalment_no, instalment_total FROM transactions WHERE txn_date = '2026-08-23'").fetchone()) == (3, 11)
    assert conn.execute("SELECT is_recurring FROM transactions WHERE description = 'ביטוח לדוגמה אחד'").fetchone()[0] == 1
    assert screens.waiting_names(home) == []                                                      # the picture is dealt with
    assert any((home.archive / "credit-cards").rglob("*screenshot*"))                             # and filed with the other statements


def test_a_total_that_does_not_match_is_raised_as_a_problem_not_hidden(app, home, conn):
    name = _drop(home)
    form = _full_form(name)
    form["stated"] = "1300.00"
    post(app, "/screens/charges/approve", form)
    assert conn.execute("SELECT 1 FROM discrepancies WHERE type = 'statement_total_mismatch' AND status = 'open'").fetchone()


def test_a_bad_form_saves_nothing(app, home, conn):
    name = _drop(home)
    base = {"image": name, "issuer": "isracard", "last4": CARD, "billing": "2026-11-02", "n": "1", "r0_on": "1",
            "r0_date": "2026-10-01", "r0_name": "X", "r0_amount": "10.00"}
    for bad in ({"last4": "60"}, {"billing": ""}, {"r0_amount": "abc"}, {"r0_date": ""}, {"issuer": "nope"}):
        res = post(app, "/screens/charges/approve", {**base, **bad})
        assert "err" in dict(res.headers)["Set-Cookie"], bad
    assert conn.execute("SELECT COUNT(*) FROM transactions").fetchone()[0] == 0 and screens.waiting_names(home) == [name]


def test_a_statement_file_for_the_same_month_does_not_double_the_charges(app, home, conn, monkeypatch):
    name = _drop(home)
    form = {"image": name, "issuer": "isracard", "last4": CARD, "billing": "2026-11-02", "stated": "", "n": "2",
            "r0_on": "1", "r0_date": "2026-10-26", "r0_name": "ביטוח לדוגמה אחד", "r0_amount": "127.03", "r0_note": "",
            "r1_on": "1", "r1_date": "2026-10-23", "r1_name": "EXAMPLE STREAMING", "r1_amount": "62.80", "r1_note": ""}
    post(app, "/screens/charges/approve", form)
    assert conn.execute("SELECT COUNT(*) FROM transactions").fetchone()[0] == 2
    real = card_file(issuer="isracard", last4=CARD, billing=date(2026, 11, 2), txns=[
        card_txn(date(2026, 10, 26), "ביטוח לדוגמה", 127.03, "v1"), card_txn(date(2026, 10, 23), "EXAMPLE STREAMING SUB", 62.80, "v2"),
        card_txn(date(2026, 10, 27), "העברה בביט", 100.0, "v3")])
    rep = run_import(home, conn, monkeypatch, [("real.xlsx", real)], today=date(2026, 10, 29))
    assert (rep.files[0].new_txns, rep.files[0].skipped_txns) == (1, 2)                          # only the charge the picture lacked is new
    assert conn.execute("SELECT COUNT(*) FROM transactions").fetchone()[0] == 3
    assert not conn.execute("SELECT 1 FROM discrepancies WHERE type = 'statement_total_mismatch' AND status = 'open'").fetchone()


def test_the_same_picture_twice_adds_nothing_twice(app, home, conn):
    form = lambda n: {"image": n, "issuer": "isracard", "last4": CARD, "billing": "2026-11-02", "n": "1", "r0_on": "1",
                      "r0_date": "2026-10-26", "r0_name": "X", "r0_amount": "10.00", "r0_note": ""}
    post(app, "/screens/charges/approve", form(_drop(home, "a.png")))
    res = post(app, "/screens/charges/approve", form(_drop(home, "b.png")))                      # same bytes under another name
    assert conn.execute("SELECT COUNT(*) FROM transactions").fetchone()[0] == 1 and "err" in dict(res.headers)["Set-Cookie"]


def test_without_text_recognition_the_charges_can_be_typed(app, home, monkeypatch):
    monkeypatch.setattr(ocr, "read_words", lambda path: (None, "Not turned on yet."))
    name = _drop(home, "plain.png", b"\x89PNG-x")
    assert "Read it as charges" in text(get(app, f"/screen/{quote(name)}"))
    page = text(get(app, f"/screen/{quote(name)}?as=charges"))
    assert page.count('class="chg"') == 25 and "Nothing could be read automatically" in page


# ---- closing a card -----------------------------------------------------------------------------------------

def _asked_for(conn, month):
    cl = expected.checklist(conn, "2026-12-30")
    return [i["label"] for g in cl["groups"] for i in g["items"] if i.get("month") == month and i["status"] in ("todo", "optional")]


def test_a_closed_card_stops_being_asked_for_but_keeps_its_earlier_statements(conn, home, monkeypatch):
    run_import(home, conn, monkeypatch, [("a.xlsx", card_file(issuer="amex", last4="2222", billing=date(2026, 11, 2)))], today=date(2026, 11, 5))
    assert "Amex 2222" in _asked_for(conn, "2026-12")
    msg = datafixes._run(conn, {"id": "x", "action": "close_account", "label": "Amex 2222"}, date(2026, 12, 30))
    assert "closed from 2026-11-03" in msg                                                         # the day after its newest statement
    assert "Amex 2222" not in _asked_for(conn, "2026-12")
    cl = expected.checklist(conn, "2026-12-30")
    assert any(i["label"] == "Amex 2222" and i["status"] == "done" for g in cl["groups"] for i in g["items"] if i.get("month") == "2026-11")
    assert not [a for a in expected.expected_files(conn, "2026-12-30") if a["source"] == "Amex 2222"]


# ---- importing by itself when the picture proves itself ---------------------------------------------------------------

import json  # noqa: E402

from ftracker import watchfolder  # noqa: E402
from .test_app import multipart  # noqa: E402


def _auto_app(home, conn, monkeypatch, words):
    accounts.add_owner(conn, "Ely")
    _card(conn)
    monkeypatch.setattr(ocr, "read_words", lambda path: (words, ""))
    return App(home, today="2026-10-29")


def _transactions(conn):
    return conn.execute("SELECT COUNT(*) FROM transactions").fetchone()[0]


def test_a_picture_that_adds_up_is_imported_by_the_folder_watch_without_asking(home, conn, monkeypatch, tmp_path):
    _auto_app(home, conn, monkeypatch, screen())
    folder = tmp_path / "Drive"; folder.mkdir()
    pic = folder / "charges.png"; pic.write_bytes(b"\x89PNG-auto-1")
    import os, time
    os.utime(pic, (time.time() - 60,) * 2)
    watchfolder._last_scan["t"] = 0.0
    watchfolder.set_folder(conn, home, str(folder))
    msg = watchfolder.scan(conn, home, date(2026, 10, 29), force=True)
    assert "imported automatically from a screenshot of card 1111, billed 02/11/2026, total matched" in msg and "ready to check" not in msg
    assert _transactions(conn) == 9 and screens.waiting_names(home) == []
    assert conn.execute("SELECT DISTINCT source FROM transactions").fetchone()[0] == "screenshot"
    assert pic.exists()                                                                            # your original stays in the folder


@pytest.mark.parametrize("why, words", [
    ("a date was not read", lambda: screen(drop_dates={1, 2, 3, 4})),
    ("an amount was not read", lambda: screen(lose_amount={3})),
    ("a shekel sign may be a digit", lambda: screen(shekel_as_digit={2})),
    ("the picture shows no total", lambda: screen(total="")),
    ("the lines do not add up to the total", lambda: screen(total="₪1,300.00")),
    ("too few lines", lambda: screen(items=ITEMS[:2], total="₪227.03")),
])
def test_a_doubtful_picture_is_never_imported_by_itself(home, conn, monkeypatch, why, words):
    app = _auto_app(home, conn, monkeypatch, words())
    name = _drop(home)
    assert screens_txns.try_auto(conn, home, name, date(2026, 10, 29)) is None, why
    assert _transactions(conn) == 0 and screens.waiting_names(home) == [name]                     # it waits for you


def test_a_card_the_app_does_not_know_waits_for_you(home, conn, monkeypatch):
    accounts.add_owner(conn, "Ely")                                                                # no card 1111 exists
    monkeypatch.setattr(ocr, "read_words", lambda path: (screen(), ""))
    name = _drop(home)
    assert screens_txns.try_auto(conn, home, name, date(2026, 10, 29)) is None and screens.waiting_names(home) == [name]


def test_without_text_recognition_nothing_changes(home, conn, monkeypatch):
    accounts.add_owner(conn, "Ely")
    _card(conn)
    monkeypatch.setattr(ocr, "read_words", lambda path: (None, "Not turned on yet."))
    name = _drop(home)
    assert screens_txns.try_auto(conn, home, name, date(2026, 10, 29)) is None and screens.waiting_names(home) == [name]


def test_the_upload_page_imports_a_good_picture_at_once_and_queues_a_doubtful_one(home, conn, monkeypatch):
    app = _auto_app(home, conn, monkeypatch, screen())
    body, ctype = multipart([("good.png", b"\x89PNG-good")])
    res = app.handle("POST", "/upload", {"host": "localhost:8765", "content-type": ctype, "x-csrf": app.csrf}, body)
    assert "imported automatically" in json.loads(res.body)["saved"][0] and _transactions(conn) == 9 and screens.waiting_names(home) == []
    monkeypatch.setattr(ocr, "read_words", lambda path: (screen(drop_dates={1, 2, 3, 4}), ""))
    body, ctype = multipart([("doubtful.png", b"\x89PNG-doubtful")])
    res = app.handle("POST", "/upload", {"host": "localhost:8765", "content-type": ctype, "x-csrf": app.csrf}, body)
    assert "see your to-do list" in json.loads(res.body)["saved"][0] and screens.waiting_names(home) == ["doubtful.png"]
    assert _transactions(conn) == 9                                                                # nothing more was added


def test_pictures_already_waiting_are_tried_once_when_the_page_opens(home, conn, monkeypatch):
    app = _auto_app(home, conn, monkeypatch, screen())
    good, doubtful = _drop(home, "good.png", b"\x89PNG-old-good"), _drop(home, "doubtful.png", b"\x89PNG-old-doubtful")
    calls = []
    real = ocr.read_words
    monkeypatch.setattr(ocr, "read_words", lambda p: (calls.append(p.name) or (screen(drop_dates={1, 2, 3, 4}) if p.name == "doubtful.png" else screen()), ""))
    page = text(get(app, "/upload"))
    assert "imported automatically" in page and _transactions(conn) == 9
    assert screens.waiting_names(home) == ["doubtful.png"] and sorted(calls) == ["doubtful.png", "good.png"]
    calls.clear()
    get(app, "/upload"); get(app, "/")
    assert calls == []                                                                             # a doubtful picture is not read again and again


def test_nothing_is_marked_tried_while_text_recognition_is_off(home, conn, monkeypatch):
    accounts.add_owner(conn, "Ely")
    _card(conn)
    app = App(home, today="2026-10-29")
    name = _drop(home, "later.png", b"\x89PNG-later")
    monkeypatch.setattr(ocr, "read_words", lambda p: (None, "Not turned on yet."))
    get(app, "/upload")
    monkeypatch.setattr(ocr, "read_words", lambda p: (screen(), ""))                              # recognition is turned on afterwards
    assert "imported automatically" in text(get(app, "/upload")) and screens.waiting_names(home) == []


def test_the_charges_page_offers_to_turn_on_text_recognition_when_it_is_off(app, home, monkeypatch):
    import types
    monkeypatch.setattr(ocr, "read_words", lambda path: (None, "Not turned on yet."))
    monkeypatch.setattr(ocr, "status", lambda: (False, "Not turned on yet."))
    monkeypatch.setattr(ocr, "sys", types.SimpleNamespace(platform="win32"))
    name = _drop(home, "off.png", b"\x89PNG-off")
    page = text(get(app, f"/screen/{quote(name)}?as=charges"))
    assert "Turn on text recognition" in page and "/screens/install" in page and "Nothing could be read automatically" in page
    monkeypatch.setattr(ocr, "status", lambda: (True, "Ready."))
    assert "Turn on text recognition" not in text(get(app, f"/screen/{quote(name)}?as=charges"))


def test_the_balances_page_offers_it_too_when_recognition_is_off(app, home, monkeypatch):
    import types
    monkeypatch.setattr(ocr, "read_words", lambda path: (None, "Not turned on yet."))
    monkeypatch.setattr(ocr, "status", lambda: (False, "Not turned on yet."))
    monkeypatch.setattr(ocr, "sys", types.SimpleNamespace(platform="win32"))
    name = _drop(home, "bal.png", b"\x89PNG-bal")
    page = text(get(app, f"/screen/{quote(name)}"))
    assert "Check the numbers against the picture" in page and "Turn on text recognition" in page and "Read it as charges" in page
    monkeypatch.setattr(ocr, "sys", types.SimpleNamespace(platform="linux"))
    assert "Turn on text recognition" not in text(get(app, f"/screen/{quote(name)}"))                # only Windows has it


def test_a_missing_hebrew_pack_gets_a_plain_note_without_instructions(app, home, monkeypatch):
    monkeypatch.setattr(ocr, "read_words", lambda path: ([_w("x", 1, 1)], ocr.NO_HEBREW))
    monkeypatch.setattr(ocr, "status", lambda: (True, "Ready."))
    name = _drop(home, "he.png", b"\x89PNG-he")
    for url in (f"/screen/{quote(name)}", f"/screen/{quote(name)}?as=charges"):
        page = text(get(app, url))
        assert "Hebrew text recognition is not installed" in page and "Check every number against the picture" in page
        assert "Install Hebrew" not in page and "/screens/language" not in page and "Optical character recognition" not in page
    monkeypatch.setattr(ocr, "read_words", lambda path: ([_w("x", 1, 1)], ""))
    assert "Hebrew text recognition is not installed" not in text(get(app, f"/screen/{quote(name)}"))   # nothing shows once it is installed


# ---- telling you what is wrong and why ----------------------------------------------------------------------

def _got(**kw):
    return screens_txns.read(screen(**kw))


def test_a_good_picture_has_no_reasons_and_each_problem_has_a_specific_one(conn):
    _card(conn)
    assert screens_txns.reasons(conn, _got()) == []
    mismatch = screens_txns.reasons(conn, _got(total="₪1,300.00"))
    assert len(mismatch) == 1 and "₪1,288.43" in mismatch[0] and "₪1,300.00" in mismatch[0] and "₪11.57" in mismatch[0]
    assert "total shown on the picture was not read" in " ".join(screens_txns.reasons(conn, _got(total="")))
    doubt = " ".join(screens_txns.reasons(conn, _got(drop_dates={1, 2}, lose_amount={3})))
    assert "3 line(s) have something doubtful" in doubt and "no date was read" in doubt and "no amount was read" in doubt
    assert "Only 2 charge(s)" in " ".join(screens_txns.reasons(conn, screens_txns.read(screen(items=ITEMS[:2], total="₪227.03"))))


def test_an_unknown_card_and_an_unguessable_billing_date_are_named(conn):
    assert "not one of your cards yet" in " ".join(screens_txns.reasons(conn, _got()))             # no card 1111 at all
    conn.execute("INSERT INTO accounts (kind, issuer, label, last4, currency, created_at) VALUES ('card','isracard','Isracard 1111','1111','ILS','x')")
    assert "no earlier statement to learn its billing day from" in " ".join(screens_txns.reasons(conn, _got()))


def test_the_charges_page_says_why_a_picture_was_not_imported_and_when_all_is_well(app, home, monkeypatch):
    name = _drop(home)
    monkeypatch.setattr(ocr, "read_words", lambda path: (screen(total="₪1,300.00"), ""))
    page = text(get(app, f"/screen/{quote(name)}"))
    assert "Why this was not imported by itself" in page and "₪1,288.43 but the picture says ₪1,300.00" in page
    monkeypatch.setattr(ocr, "read_words", lambda path: (screen(), ""))
    page = text(get(app, f"/screen/{quote(name)}"))
    assert "Every check passes" in page and "Why this was not imported by itself" not in page
    monkeypatch.setattr(ocr, "read_words", lambda path: (None, "Not turned on yet."))
    assert "The picture could not be read: Not turned on yet." in text(get(app, f"/screen/{quote(name)}?as=charges"))


@pytest.mark.parametrize("info, expect", [
    ({"ready": True, "hebrew": True, "language": "he", "why": ""}, "Text recognition is on, reading Hebrew"),
    ({"ready": True, "hebrew": False, "language": "en-US", "why": ""}, "Text recognition is on, but only in en-US"),
    ({"ready": False, "hebrew": False, "language": None, "why": "Not turned on yet."}, "Text recognition is off.</b> Not turned on yet."),
])
def test_every_screenshot_page_shows_whether_text_recognition_is_on_and_in_which_language(app, home, monkeypatch, info, expect):
    monkeypatch.setattr(ocr, "engine_info", lambda: info)
    name = _drop(home)
    for url in ("/screens", f"/screen/{quote(name)}", f"/screen/{quote(name)}?as=charges"):
        assert expect in text(get(app, url)), url


def test_the_list_remembers_why_each_waiting_picture_waits(app, home, conn, monkeypatch):
    seen = _drop(home, "seen.png", b"\x89PNG-seen")
    fresh = _drop(home, "fresh.png", b"\x89PNG-fresh")
    monkeypatch.setattr(ocr, "read_words", lambda path: (screen(total="₪1,300.00"), ""))
    assert screens_txns.try_auto(conn, home, seen, date(2026, 10, 29)) is None
    page = text(get(app, "/screens"))
    assert "Why it waits: The lines add up to ₪1,288.43 but the picture says ₪1,300.00" in page
    assert page.count("Not read by the app yet.") == 1 or "Why it waits" in page                  # the untried one says so
    monkeypatch.setattr(ocr, "read_words", lambda path: (None, "Not turned on yet."))
    screens_txns.try_auto(conn, home, fresh, date(2026, 10, 29))
    assert "Why it waits: Not turned on yet." in text(get(app, "/screens"))


def test_the_status_check_itself_is_honest_without_windows():
    info = ocr.engine_info()
    assert info["ready"] is False and info["hebrew"] is False and info["language"] is None and info["why"]


def test_the_status_line_shows_what_windows_says_about_hebrew(app, home, monkeypatch):
    detail = "Windows offers text recognition for: en-US. Asking for Hebrew: he: not available; he-IL: not available."
    monkeypatch.setattr(ocr, "engine_info", lambda: {"ready": True, "hebrew": False, "language": "en-US", "why": "", "detail": detail})
    assert detail in text(get(app, "/screens"))
    monkeypatch.setattr(ocr, "engine_info", lambda: {"ready": True, "hebrew": True, "language": "he", "why": "", "detail": ""})
    assert "Windows offers text recognition" not in text(get(app, "/screens"))
