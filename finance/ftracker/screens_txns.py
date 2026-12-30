"""Card charges from a screenshot: the list a card company's app shows ("charges for the next billing date").

Text recognition is imperfect on a phone screenshot (a shekel sign read as a digit, a missing date), so nothing here is
trusted blindly: every line comes back with notes about what looks doubtful, the lines are added up against the total the
picture shows, and the review page lets you fix anything before the charges are saved.
"""
import json
import re
import sqlite3
from collections import Counter
from datetime import date, timedelta

from . import screens
from .parsers.base import ParsedFile, ParsedStatement, ParsedTxn, apply_detail, clean

_BIDI = re.compile("[‎‏‪-‮⁦-⁩]")
_DATE = re.compile(r"(?<!\d)(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})(?!\d)")
_MONEY = re.compile(r"^\(?(?P<n1>-)?[₪]?(?P<n2>-)?(?P<num>\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})(?P<n3>-)?\)?$")
_TOTAL = re.compile(r'סה["״”\']?כ|סהכ|לחיוב\s+החודש')
_HEADER = re.compile(r"עסקאות")
_CARD_WORDS = ("מסטרקארד", "מאסטרקארד", "ויזה", "ישראכרט", "אמריקן", "אקספרס", "כאל", "מקס", "כרטיס", "פלטינה", "וורלד", "זהב", "קלאסיק", "mastercard", "visa")
_NOTE_WORDS = ("הוראת", "קבע", "תשלום", "מתוך", "אתר", 'חו"ל', "חו״ל", "הנחה", "הנחת")
ISSUER_WORDS = (("אמריקן", "amex"), ("אקספרס", "amex"), ("כאל", "cal"), ("מקס", "max"), ("ישראכרט", "isracard"))


def _text(row: list[dict]) -> str:
    return _BIDI.sub("", " ".join(w["text"] for w in sorted(row, key=lambda w: -w["x"])))


def _money(token: str) -> float | None:
    m = _MONEY.match(_BIDI.sub("", token).strip())
    if not m:
        return None
    value = float(m.group("num").replace(",", ""))
    negative = bool(m.group("n1") or m.group("n2") or m.group("n3")) or (token.strip().startswith("(") and token.strip().endswith(")"))
    return -value if negative else value


def _date(token_text: str) -> date | None:
    m = _DATE.search(token_text)
    if not m:
        return None
    d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
    y += 2000 if y < 100 else 0
    try:
        return date(y, mo, d)
    except ValueError:
        return None


def _name(tokens: list[str]) -> str:
    """The merchant name from the words of a line. A lone digit left at the end is a misread sign, not part of the name."""
    name = clean(" ".join(x for x in tokens if x != "₪"))
    return re.sub(r"\s+\d$", "", name)


def _rows(words: list[dict]) -> list[list[dict]]:
    return screens._rows(words)


def looks_like(words: list[dict] | None) -> bool:
    """A list of card charges: dated lines with amounts, under a card title or a "total to be charged" line."""
    if not words:
        return False
    rows = _rows(words)
    dated = sum(1 for r in rows if _DATE.search(_text(r)))
    amounts = sum(1 for r in rows for w in r if _money(w["text"]) is not None)
    has_total = any(_TOTAL.search(_text(r)) for r in rows)
    has_card = any(re.search(r"(?<!\d)\d{4}(?!\d)", _text(r)) and any(k in _text(r).lower() for k in _CARD_WORDS) for r in rows[:6])
    return dated >= 3 and amounts >= 4 and (has_total or has_card or any(_HEADER.search(_text(r)) for r in rows[:6]))


def read(words: list[dict]) -> dict:
    """What the picture shows: the card, the charges (each with notes about doubts) and the total it states."""
    rows = _rows(words)
    card_text, last4, product, stated, header_at = "", None, "", None, None
    for i, r in enumerate(rows[:8]):
        t = _text(r)
        m = re.search(r"(?<!\d)(\d{4})(?!\d)", t)
        if m and any(k in t.lower() for k in _CARD_WORDS) and not _DATE.search(t):
            card_text, last4 = t, m.group(1)
            product = re.sub(r"\s*\d{4}\s*", " ", t).strip()
            break
    for i, r in enumerate(rows):
        if _HEADER.search(_text(r)) and any(k in _text(r) for k in ("חיוב", "למועד")):
            header_at = i
            break
    lines: list[dict] = []
    cur: dict | None = None
    for r in rows[(header_at + 1 if header_at is not None else 0):]:
        t = _text(r)
        tokens = sorted(r, key=lambda w: -w["x"])
        amounts = [(w, _money(w["text"])) for w in tokens]
        amounts = [(w, v) for w, v in amounts if v is not None]
        if _TOTAL.search(t):
            if amounts:
                stated = abs(amounts[-1][1])
            break
        d = _date(t)
        words_only = [w["text"] for w in tokens if _money(w["text"]) is None and not _DATE.search(w["text"])]
        if amounts and any(re.search(r"[\u0590-\u05ff A-Za-z]{2,}", x) for x in words_only) and not (d and any("הנחה" in x or "הנחת" in x for x in words_only)):
            cur = {"description": _name(words_only), "amount": amounts[0][1], "date": d, "notes": [], "flags": []}
            lines.append(cur)
            continue
        hebrew = len(re.findall(r"[\u0590-\u05ff]", " ".join(words_only)))
        if not amounts and not d and hebrew >= 3 and not any(k in t for k in _NOTE_WORDS):
            # a charge whose amount was not read (a minus sign or a shekel sign confuses it): still a line, for you to complete
            cur = {"description": _name(words_only), "amount": None, "date": None, "notes": [], "flags": []}
            lines.append(cur)
            continue
        if cur is None:
            continue
        if d and cur["date"] is None:
            cur["date"] = d
        note = clean(" ".join(x for x in words_only if x != "₪"))
        if note:
            cur["notes"].append(note + (f" ₪{amounts[0][1]:,.2f}" if amounts and any("הנחה" in x or "הנחת" in x for x in words_only) else ""))
    # a date the recognition missed: the list runs newest to oldest, so a line between two lines of the same day is that day
    for i, ln in enumerate(lines):
        if ln["date"] is None:
            before = next((lines[j]["date"] for j in range(i - 1, -1, -1) if lines[j]["date"]), None)
            after = next((lines[j]["date"] for j in range(i + 1, len(lines)) if lines[j]["date"]), None)
            if before and before == after:
                ln["date"], ln["flags"] = before, ln["flags"] + ["date guessed from the lines around it"]
            else:
                ln["flags"].append("no date was read")
        if ln["amount"] is None:
            ln["flags"].append("no amount was read")
    for ln in lines:
        ln["note"] = " · ".join(ln.pop("notes"))
        if ln["amount"] is not None and re.search(r"(?<![\d.])[16]\d{3,}\.\d{2}$", f'{abs(ln["amount"]):.2f}'):
            ln["flags"].append("check the amount: a leading 1 or 6 may be the shekel sign")
        if not re.search(r"[\u0590-\u05ffA-Za-z]{2}", ln["description"]):
            ln["flags"].append("no name was read")
    return {"card_text": card_text, "last4": last4, "product": product, "stated_total": stated, "lines": lines}


# ---- turning it into a statement -----------------------------------------------------------------------------

def find_account(conn: sqlite3.Connection, last4: str | None):
    if not last4:
        return None
    return conn.execute("SELECT * FROM accounts WHERE kind = 'card' AND last4 = ? ORDER BY active DESC, id LIMIT 1", (last4,)).fetchone()


def guess_issuer(conn: sqlite3.Connection, last4: str | None, card_text: str) -> str | None:
    acct = find_account(conn, last4)
    if acct and acct["issuer"] not in ("manual",):
        return acct["issuer"]
    for word, issuer in ISSUER_WORDS:
        if word in card_text:
            return issuer
    return None


def guess_billing(conn: sqlite3.Connection, last4: str | None, dates: list[date]) -> date | None:
    """The card's usual billing day, in the first month after the newest charge on the list."""
    acct = find_account(conn, last4)
    dates = [d for d in dates if d]
    if not acct or not dates:
        return None
    days = [date.fromisoformat(r[0]).day for r in conn.execute("SELECT billing_date FROM statements WHERE account_id = ? AND billing_date IS NOT NULL", (acct["id"],))]
    if not days:
        return None
    day = Counter(days).most_common(1)[0][0]
    newest = max(dates)
    y, m = newest.year, newest.month
    for _ in range(3):
        cand = date(y, m, min(day, 28))
        if cand > newest:
            return cand
        y, m = (y, m + 1) if m < 12 else (y + 1, 1)
    return None


def to_parsed(issuer: str, last4: str, product: str, billing: date, stated_total: float | None, lines: list[dict]) -> ParsedFile:
    """lines: date, description, amount (as shown: a charge is positive, a refund negative), note. Zero lines are left out."""
    txns = []
    for ln in lines:
        amount = round(float(ln["amount"]), 2)
        if amount == 0:
            continue
        t = ParsedTxn(txn_date=ln["date"], description=clean(ln["description"]) or "(no name)", amount=-amount, currency="ILS")
        apply_detail(t, ln.get("note", ""))
        txns.append(t)
    st = ParsedStatement(issuer=issuer, account_kind="card", last4=last4, product=product or "card", billing_date=billing, period_start=None,
                         period_end=None, stated_total=stated_total, currency="ILS", txns=txns, holder_text="")
    return ParsedFile(issuer, "card_screenshot", [st])


# ---- importing by itself, when the picture proves itself ----------------------------------------------------------

TRIED_KEY = "screens_auto_tried"


def _tried(conn: sqlite3.Connection) -> set[str]:
    row = conn.execute("SELECT value FROM settings WHERE key = ?", (TRIED_KEY,)).fetchone()
    return set(json.loads(row[0])) if row else set()


def _remember_tried(conn: sqlite3.Connection, path) -> None:
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (TRIED_KEY, json.dumps(sorted(_tried(conn) | {screens.sha(path)})[-500:])))
    conn.commit()


def retry_waiting(conn: sqlite3.Connection, home, today: date) -> list[str]:
    """Pictures that were already waiting (they came before this existed, or text recognition was off): each is tried once."""
    out = []
    tried = _tried(conn)
    for name in screens.waiting_names(home):
        if screens.sha(screens.dir_of(home) / name) in tried:
            continue
        msg = try_auto(conn, home, name, today)
        if msg:
            out.append(msg)
    return out


def reasons(conn: sqlite3.Connection, got: dict) -> list[str]:
    """Why this picture would not be imported by itself, in plain words. Empty means every check passes.
    The automatic import and the review page both use this, so what you read is exactly what the app decided."""
    out: list[str] = []
    lines, last4, stated = got["lines"], got["last4"], got["stated_total"]
    if len(lines) < 3:
        out.append(f"Only {len(lines)} charge(s) were read; at least 3 are needed to trust a picture.")
    if not last4:
        out.append("The card's last 4 digits were not read from the title.")
    else:
        acct = find_account(conn, last4)
        if not acct:
            out.append(f"The card ending {last4} is not one of your cards yet. Import one of its statements first, or approve this picture by hand.")
        elif not guess_issuer(conn, last4, got["card_text"]):
            out.append(f"The card company for {last4} is not known.")
        else:
            dates = [ln["date"] for ln in lines if ln["date"]]
            billing = guess_billing(conn, last4, dates)
            if billing is None:
                out.append("The billing date could not be worked out: this card has no earlier statement to learn its billing day from.")
            elif dates and (billing - max(dates)).days > 45:
                out.append(f"The guessed billing date ({billing:%d/%m/%Y}) is more than 45 days after the newest charge, which looks wrong.")
    doubtful = [ln for ln in lines if ln["flags"] or ln["date"] is None or ln["amount"] is None]
    if doubtful:
        kinds = sorted({f for ln in doubtful for f in ln["flags"]} | ({"no date was read"} if any(ln["date"] is None for ln in doubtful) else set())
                       | ({"no amount was read"} if any(ln["amount"] is None for ln in doubtful) else set()))
        out.append(f"{len(doubtful)} line(s) have something doubtful: " + "; ".join(kinds) + ".")
    if stated is None:
        out.append("The total shown on the picture was not read, so the lines cannot be checked against it. Type it in the box to check.")
    elif not any(ln["amount"] is None for ln in lines):
        total = round(sum(ln["amount"] for ln in lines), 2)
        if total != round(stated, 2):
            out.append(f"The lines add up to ₪{total:,.2f} but the picture says ₪{stated:,.2f} (a difference of ₪{abs(total - stated):,.2f}): "
                       "an amount, a minus sign or a whole line was misread.")
    return out


REASON_KEY = "screens_reason"


def _remember_reason(conn: sqlite3.Connection, path, text: str) -> None:
    row = conn.execute("SELECT value FROM settings WHERE key = ?", (REASON_KEY,)).fetchone()
    data = json.loads(row[0]) if row else {}
    data[screens.sha(path)] = text
    if len(data) > 200:
        data = dict(list(data.items())[-200:])
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (REASON_KEY, json.dumps(data, ensure_ascii=False)))
    conn.commit()


def reason_for(conn: sqlite3.Connection, path) -> str:
    """What the app said the last time it tried this picture by itself ('' if it never did)."""
    row = conn.execute("SELECT value FROM settings WHERE key = ?", (REASON_KEY,)).fetchone()
    try:
        return (json.loads(row[0]) if row else {}).get(screens.sha(path), "")
    except (OSError, ValueError):
        return ""


def try_auto(conn: sqlite3.Connection, home, name: str, today: date) -> str | None:
    """Import a charges screenshot without asking, but only when nothing is doubtful (see reasons()). Anything else stays in your
    to-do list, with the reason remembered so you can see why. Returns a short message when it imported, else None."""
    from . import importer, ocr
    try:
        path = screens.dir_of(home) / name
        words, why = ocr.read_words(path)
        if not words:
            _remember_reason(conn, path, why or "The picture could not be read.")
            return None                                                    # no text recognition (yet): try again another time
        _remember_tried(conn, path)
        if not looks_like(words):
            _remember_reason(conn, path, "This does not look like a list of card charges (balance pictures always wait for your approval).")
            return None
        got = read(words)
        problems = reasons(conn, got)
        if problems:
            _remember_reason(conn, path, " ".join(problems))
            return None
        lines, last4, stated = got["lines"], got["last4"], got["stated_total"]
        acct = find_account(conn, last4)
        dates = [ln["date"] for ln in lines]
        billing = guess_billing(conn, last4, dates)
        parsed = to_parsed(guess_issuer(conn, last4, got["card_text"]), last4, acct["label"], billing, stated, lines)
        res = importer.import_parsed(home, conn, parsed, path, today)
        screens.mark_done(conn, path)
        if res.status != "imported":
            return None
        extra = f", {res.skipped_txns} already here from a statement" if res.skipped_txns else ""
        return f"{res.new_txns} charge(s) imported automatically from a screenshot of card {last4}, billed {billing:%d/%m/%Y}, total matched{extra}"
    except Exception as exc:                                               # never let a picture break a folder check or an upload
        try:
            _remember_reason(conn, screens.dir_of(home) / name, f"Something went wrong while reading it ({type(exc).__name__}).")
        except Exception:
            pass
        return None
