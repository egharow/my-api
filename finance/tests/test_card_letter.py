"""The card company's letter ("פרוט פעולותיך") read from its text lines. Everything here is invented."""
import re
from datetime import date

import pytest

from ftracker.parsers import card_letter
from ftracker.parsers.base import ParseError
from .helpers import card_file, card_txn, run_import

HEB = re.compile(r"[א-ת]")


def pdf_line(text):
    """The PDF stores a Hebrew line back to front: words in reverse order, letters in reverse order."""
    return " ".join(t[::-1] if HEB.search(t) else t for t in reversed(text.split()))


def letter(rows, total, last4="1234", company="ישראכרט", credits=None, billing="02/12/2026"):
    cover = [f"{last4} תורפסב םייתסמש סיטרכ", pdf_line("רצ\"ב עמוד אחד של פרוט פעולותיך בארץ"), pdf_line(company + " בע''מ")]
    body = [f"{last4} :תורפסב םייתסמש סיטרכ", f"{billing}דעומל 01/12/2026 ךיראתל דע"] + [pdf_line(r) for r in rows]
    if credits is not None:
        body.append(pdf_line(f'סך זיכוי בש"ח: 18/11/2026 {credits}'))
    body.append(pdf_line(f'סך חיוב בש"ח: 02/12/2026 {total}'))
    return [cover, body]


ROWS = ["03/11 100001 חנות דוגמה 40.50 40.50", "10/11 100002 קפה דוגמה 9.50 9.50",
        "25/11 100003 ביטוח דוגמה 1200.00 100.00 תשלום 4 מ 12", "26/11 100004 מנוי דוגמה 20.00 20.00",
        "27/11 קרן דוגמה 15.00 0.00 הנחה 15 ש\"ח"]


def test_a_letter_is_recognised_and_read_with_its_instalment_and_year():
    pages = letter(ROWS, "170.00")
    assert card_letter.looks_like(pages)
    got = card_letter.parse_pages(pages)
    st = got.statements[0]
    assert (got.issuer, st.last4, st.billing_date, st.stated_total, got.provisional) == ("isracard", "1234", date(2026, 12, 2), 170.0, True)
    assert [t.amount for t in st.txns] == [-40.5, -9.5, -100.0, -20.0]               # the fully discounted line is not a charge
    assert st.txns[0].description == "חנות דוגמה" and st.txns[0].txn_date == date(2026, 11, 3) and st.txns[0].voucher == "100001"
    inst = st.txns[2]
    assert (inst.instalment_no, inst.instalment_total, inst.instalment_full) == (4, 12, 1200.0)


def test_the_company_decides_the_issuer_and_a_january_charge_reads_december_purchases_as_last_year():
    got = card_letter.parse_pages(letter(ROWS[:1], "40.50", company="פרימיום אקספרס", billing="02/01/2027"))
    assert got.issuer == "amex" and got.statements[0].txns[0].txn_date == date(2026, 11, 3)
    dec = card_letter.parse_pages(letter(["28/12 100009 חנות דוגמה 10.00 10.00"], "10.00", billing="02/01/2027"))
    assert dec.statements[0].txns[0].txn_date == date(2026, 12, 28)


def test_a_credit_is_money_back_and_the_total_may_be_before_it():
    rows = ["09/09 900001 החזר דוגמה - -300.00 -300.00 זיכוי", "03/11 100001 חנות דוגמה 400.00 400.00"]
    got = card_letter.parse_pages(letter(rows, "400.00", credits="-300"))              # printed total is before the credit
    assert [t.amount for t in got.statements[0].txns] == [300.0, -400.0] and got.statements[0].stated_total == 100.0


def test_lines_that_do_not_add_up_to_the_printed_total_are_refused():
    with pytest.raises(ParseError):
        card_letter.parse_pages(letter(ROWS, "171.00"))


def test_other_pdfs_are_not_taken_for_a_letter():
    assert not card_letter.looks_like([["x"]]) and not card_letter.looks_like([["x"], ["y"]])


def test_a_discounted_line_keeps_the_amount_before_the_discount_to_match_a_statement():
    rows = ["25/11 100005 יציל דוגמה 14.80 14.28 הנחה 0.52 ש\"ח"]
    t = card_letter.parse_pages(letter(rows, "14.28")).statements[0].txns[0]
    assert t.amount == -14.28 and t.alt_amount == -14.8


def _count(conn):
    return conn.execute("SELECT COUNT(*) FROM transactions").fetchone()[0]


def test_a_letter_then_the_statement_counts_each_charge_once(home, conn, monkeypatch):
    run_import(home, conn, monkeypatch, [("l.pdf", card_letter.parse_pages(letter(ROWS, "170.00")))])
    assert _count(conn) == 4
    real = card_file(last4="1234", billing=date(2026, 12, 2), txns=[
        card_txn(date(2026, 11, 3), "חנות דוגמה", 40.5, "a1"), card_txn(date(2026, 11, 10), "קפה דוגמה", 9.5, "a2"),
        card_txn(date(2026, 11, 25), "ביטוח דוגמה", 100.0, "a3"), card_txn(date(2026, 11, 26), "מנוי דוגמה", 20.0, "a4")])
    run_import(home, conn, monkeypatch, [("s.xlsx", real)], today=date(2026, 12, 5))
    assert _count(conn) == 4 and conn.execute("SELECT COUNT(*) FROM statements").fetchone()[0] == 1


def test_the_statement_then_the_letter_adds_nothing_even_for_a_discounted_line(home, conn, monkeypatch):
    real = card_file(last4="1234", billing=date(2026, 12, 2), txns=[
        card_txn(date(2026, 11, 25), "יציל דוגמה", 14.8, "a1"), card_txn(date(2026, 11, 26), "מנוי דוגמה", 20.0, "a2")])
    run_import(home, conn, monkeypatch, [("s.xlsx", real)], today=date(2026, 12, 5))
    rows = ["25/11 100005 יציל דוגמה 14.80 14.28 הנחה 0.52 ש\"ח", "26/11 100004 מנוי דוגמה 20.00 20.00"]
    run_import(home, conn, monkeypatch, [("l.pdf", card_letter.parse_pages(letter(rows, "34.28")))], today=date(2026, 12, 6))
    assert _count(conn) == 2
