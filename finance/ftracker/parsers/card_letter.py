"""The letter a card company sends when you ask for "פירוט פעולותיך" up to a date (Isracard and American Express).

It is a text PDF with a cover page and then a table of purchases for one coming charge. The PDF stores Hebrew back to
front, so each line is turned around word by word and then read with plain patterns. The lines must add up to the
total the letter prints, otherwise the file is refused rather than guessed.
"""
import re
from datetime import date

from .base import ParseError, ParsedFile, ParsedStatement, ParsedTxn, clean

_HEBREW = re.compile(r"[א-ת]")
_LAST4 = re.compile(r"^(\d{4}) :?תורפסב")                       # raw text: the cover reads "<digits> תורפסב םייתסמש סיטרכ"
_FOR = re.compile(r"(\d{2})/(\d{2})/(\d{4})דעומל")             # raw text: "02/12/2026דעומל" = for the charge of 02/12/2026
_ROW = re.compile(r"^(\d{2})/(\d{2})\s+(?:(\d+)\s+)?(.+?)\s+(-?\d+(?:,\d{3})*\.\d{2})\s+(-?\d+(?:,\d{3})*\.\d{2})(?:\s+(.*))?$")
_TOTAL = re.compile(r"^סך חיוב בש\"ח:\s*(\d{2})/(\d{2})/(\d{4})\s+(-?[\d,]+\.\d{2})")
_CREDIT = re.compile(r"^סך זיכוי בש\"ח:\s*\S+\s+(-?[\d,]+(?:\.\d+)?)")
_INSTALMENT = re.compile(r"תשלום\s+(\d+)\s+מ(?:תוך)?\s+(\d+)")


def read_pages(path) -> list[list[str]]:
    """Each page as lines of text, as the PDF gives them (Hebrew back to front)."""
    import pdfplumber
    with pdfplumber.open(path) as pdf:
        return [(page.extract_text() or "").splitlines() for page in pdf.pages]


def _turn(line: str) -> str:
    return " ".join(t[::-1] if _HEBREW.search(t) else t for t in reversed(line.split()))


def looks_like(pages: list[list[str]]) -> bool:
    if len(pages) < 2:
        return False
    cover = " ".join(_turn(l) for l in pages[0])
    return "פרוט" in cover and "עמוד" in cover and ("ישראכרט" in cover or "אקספרס" in cover) and any(_FOR.search(l) for p in pages[1:] for l in p)


def _num(text: str) -> float:
    return float(text.replace(",", ""))


def parse_pages(pages: list[list[str]]) -> ParsedFile:
    cover = " ".join(_turn(l) for l in pages[0])
    amex = "אקספרס" in cover
    last4 = next((m.group(1) for p in pages[:2] for l in p if (m := _LAST4.match(l.strip()))), None)
    billing = next((date(int(m.group(3)), int(m.group(2)), int(m.group(1))) for p in pages[1:] for l in p if (m := _FOR.search(l))), None)
    if not last4 or not billing:
        raise ParseError("the card number or the charge date was not found")
    txns: list[ParsedTxn] = []
    printed = credits = None
    for page in pages[1:]:
        for raw in page:
            line = _turn(clean(raw))
            if (m := _TOTAL.match(line)):
                printed = _num(m.group(4))
                continue
            if (m := _CREDIT.match(line)):
                credits = _num(m.group(1))
                continue
            m = _ROW.match(line)
            if not m:
                continue
            day, month, voucher, name, full, charged, rest = m.groups()
            charge = _num(charged)
            if charge == 0:
                continue                                              # fully discounted, nothing is charged
            year = billing.year if int(month) <= billing.month else billing.year - 1
            try:
                when = date(year, int(month), int(day))
            except ValueError:
                raise ParseError(f"a date could not be read: {day}/{month}")
            t = ParsedTxn(txn_date=when, description=clean(name).rstrip("- ").strip() or clean(name), amount=-charge, currency="ILS",
                          voucher=voucher, detail=clean(rest or ""))
            if (mi := _INSTALMENT.search(rest or "")):
                t.instalment_no, t.instalment_total = int(mi.group(1)), int(mi.group(2))
                t.instalment_full = _num(full)
            elif abs(_num(full) - charge) > 0.005 and "הנחה" in (rest or ""):
                t.alt_amount = -_num(full)                            # a discount: the statement may show the amount before it
            txns.append(t)
    if not txns or printed is None:
        raise ParseError("no purchases or no total were found")
    net = round(sum(-t.amount for t in txns), 2)
    if abs(net - printed) > 0.005 and not (credits is not None and abs(net - (printed + credits)) < 0.005):
        raise ParseError(f"the lines add up to {net:,.2f} but the letter says {printed:,.2f}")
    st = ParsedStatement(issuer="amex" if amex else "isracard", account_kind="card", last4=last4,
                         product="American Express" if amex else "Isracard", billing_date=billing,
                         period_start=min(t.txn_date for t in txns), period_end=max(t.txn_date for t in txns),
                         stated_total=net, currency="ILS", txns=txns)
    return ParsedFile(st.issuer, "card_export", [st], provisional=True)
