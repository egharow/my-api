"""Bank balances follow the newest bank statement. Every name and amount here is invented."""
from datetime import date

import pytest

from ftracker import accounts, balances, importer
from ftracker.web import App
from .helpers import bank_file, card_file, run_import
from .test_web import get, text

ROWS = [(date(2026, 9, 2), "משכורת דוגמה", 5000.0), (date(2026, 9, 9), "חנות דוגמה", -250.5), (date(2026, 10, 3), "שכר דירה דוגמה", -1500.0)]
CLOSING = round(10000 + 5000 - 250.5 - 1500, 2)                         # 13,249.50, the running balance after the last line


def _bal(conn, label="Leumi 9999"):
    return [(r["as_of"], r["amount"], r["note"]) for r in conn.execute(
        "SELECT as_of, amount, note FROM balances b JOIN accounts a ON a.id = b.account_id WHERE a.label = ? ORDER BY as_of", (label,))]


def test_importing_a_bank_statement_saves_its_closing_balance(home, conn, monkeypatch):
    run_import(home, conn, monkeypatch, [("b.pdf", bank_file(ROWS))])
    assert _bal(conn) == [("2026-10-04", CLOSING, "from the bank statement ending 2026-10-04")]       # as of the statement's last day


def test_a_newer_statement_adds_a_newer_balance_and_an_older_one_never_replaces_it(home, conn, monkeypatch):
    run_import(home, conn, monkeypatch, [("a.pdf", bank_file(ROWS))])
    newer = bank_file([(date(2026, 11, 5), "קנייה דוגמה", -100.0)], start=date(2026, 10, 5), end=date(2026, 11, 6), opening=CLOSING)
    run_import(home, conn, monkeypatch, [("b.pdf", newer)], today=date(2026, 11, 7))
    assert [(a, b) for a, b, _ in _bal(conn)] == [("2026-10-04", CLOSING), ("2026-11-06", round(CLOSING - 100, 2))]
    # the old statement arrives again, in another file: nothing new is added or changed
    older = bank_file(ROWS[:2], start=date(2026, 7, 4), end=date(2026, 9, 30))
    run_import(home, conn, monkeypatch, [("c.pdf", older)], today=date(2026, 11, 8))
    assert len(_bal(conn)) == 2


def test_a_balance_you_typed_is_never_overwritten(home, conn, monkeypatch):
    run_import(home, conn, monkeypatch, [("a.pdf", bank_file(ROWS))])
    balances.set_balance(conn, "Leumi 9999", 1.0, "2026-10-04", note="typed")                         # same day, typed by hand
    balances.set_balance(conn, "Leumi 9999", 2.0, "2026-12-01", note="typed later")
    assert balances.sync_from_statements(conn) == []
    assert [(a, b) for a, b, _ in _bal(conn)] == [("2026-10-04", 1.0), ("2026-12-01", 2.0)]


def test_running_it_again_adds_nothing_and_it_also_fills_in_statements_imported_earlier(home, conn, monkeypatch):
    run_import(home, conn, monkeypatch, [("a.pdf", bank_file(ROWS))])
    assert balances.sync_from_statements(conn) == []                                                   # idempotent
    conn.execute("DELETE FROM balances")                                                               # as if the statement was imported before this existed
    conn.commit()
    assert balances.sync_from_statements(conn) == [f"Leumi 9999: {CLOSING:,.2f} as of 2026-10-04"]


def test_a_broken_running_balance_is_not_trusted(home, conn, monkeypatch):
    f = bank_file(ROWS)
    f.statements[0].txns[1].balance_after += 40.0                                                      # a line altered: the chain breaks
    run_import(home, conn, monkeypatch, [("a.pdf", f)])
    assert conn.execute("SELECT 1 FROM discrepancies WHERE type = 'balance_chain' AND status = 'open'").fetchone()
    assert _bal(conn) == []                                                                            # no balance is invented from bad data


def test_several_lines_on_the_last_day_still_give_one_closing_balance(home, conn, monkeypatch):
    rows = [(date(2026, 10, 2), "א דוגמה", -100.0), (date(2026, 10, 3), "ב דוגמה", -50.0), (date(2026, 10, 3), "ג דוגמה", 20.0)]
    run_import(home, conn, monkeypatch, [("a.pdf", bank_file(rows))])
    assert _bal(conn)[0][:2] == ("2026-10-04", 9870.0)


def test_cards_and_statements_without_a_running_balance_are_left_alone(home, conn, monkeypatch):
    run_import(home, conn, monkeypatch, [("c.xlsx", card_file(last4="1111"))])
    assert conn.execute("SELECT COUNT(*) FROM balances").fetchone()[0] == 0                            # a card has no balance to follow


def test_the_balances_page_says_the_number_came_from_a_statement(home, conn, monkeypatch):
    accounts.add_owner(conn, "Dana")
    run_import(home, conn, monkeypatch, [("a.pdf", bank_file(ROWS))])
    conn.commit()
    page = text(get(App(home, today="2026-10-05"), "/balances"))
    import re
    assert re.search(r"13,2(49|50)", page) and "from statement" in page                                 # the page shows whole shekels
