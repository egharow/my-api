"""Balances you type in (pension, savings, investments, property...) and net worth from them."""
import sqlite3
from collections import Counter
from datetime import date, timedelta

from . import fx
from .accounts import find_account
from .db import audit, now

DUE_DAYS = 35      # a balance is due about once a month
STALE_DAYS = 35
ASSET_KINDS = ("bank", "investment", "pension", "savings", "real_estate", "loan", "other")


def set_balance(conn: sqlite3.Connection, ref: str, amount: float, as_of: str | None = None,
                currency: str | None = None, batch_id: int | None = None, note: str | None = None) -> None:
    set_balance_for(conn, find_account(conn, ref)["id"], amount, as_of, currency, batch_id, note)


def set_balance_for(conn: sqlite3.Connection, account_id: int, amount: float, as_of: str | None = None,
                    currency: str | None = None, batch_id: int | None = None, note: str | None = None) -> None:
    acct = conn.execute("SELECT * FROM accounts WHERE id = ?", (account_id,)).fetchone()
    as_of = as_of or date.today().isoformat()
    if acct["kind"] == "loan" and amount > 0:
        amount = -amount           # debts are stored as negative balances
    conn.execute(
        """INSERT INTO balances (account_id, as_of, amount, currency, batch_id, note, created_at)
           VALUES (?,?,?,?,?,?,?) ON CONFLICT(account_id, as_of)
           DO UPDATE SET amount = excluded.amount, currency = excluded.currency, note = excluded.note""",
        (acct["id"], as_of, amount, (currency or acct["currency"]).upper(), batch_id, note, now()))
    audit(conn, "set_balance", "account", acct["id"], f"{amount} on {as_of}")
    conn.commit()


STATEMENT_NOTE = "from the bank statement ending "


def _statement_closing(conn: sqlite3.Connection, account_id: int):
    """(closing balance, as-of date) from the newest bank statement lines, or None when it cannot be told exactly:
    no running balance in the statements, a line that was split, lines on the newest day that do not chain to one
    closing balance, or an open 'running balance does not add up' problem on one of the account's statements."""
    row = conn.execute("SELECT MAX(txn_date) FROM transactions WHERE account_id = ? AND balance_after IS NOT NULL", (account_id,)).fetchone()
    if not row or not row[0]:
        return None
    day = row[0]
    if conn.execute("""SELECT 1 FROM discrepancies d JOIN statements s ON d.fingerprint = 'chain:' || s.id
                       WHERE d.type = 'balance_chain' AND d.status = 'open' AND s.account_id = ?""", (account_id,)).fetchone():
        return None
    lines = conn.execute("""SELECT amount, balance_after, split_of, split_total FROM transactions
                            WHERE account_id = ? AND txn_date = ? AND balance_after IS NOT NULL""", (account_id, day)).fetchall()
    if any(r["split_of"] is not None or r["split_total"] is not None for r in lines):
        return None
    after = Counter(round(r["balance_after"], 2) for r in lines)
    before = Counter(round(r["balance_after"] - r["amount"], 2) for r in lines)
    closing = after - before                                     # the balance no other line starts from: the last one of the day
    if len(closing) != 1 or sum(closing.values()) != 1:
        return None
    end = conn.execute("SELECT MAX(period_end) FROM statements WHERE account_id = ?", (account_id,)).fetchone()[0]
    return next(iter(closing)), max(day, end or day)


def sync_from_statements(conn: sqlite3.Connection, account_ids: list[int] | None = None) -> list[str]:
    """Bank balances come from the bank statements: the closing balance of the newest statement is saved as that account's balance
    on that date. It only ever adds a newer balance; a balance you typed (or one already saved for that date or later) is never touched.
    Safe to run again and again. Returns one line per balance it added."""
    out = []
    today = date.today().isoformat()
    for a in conn.execute("SELECT id, label FROM accounts WHERE kind = 'bank' AND active = 1 AND (closed_on IS NULL OR closed_on > ?)", (today,)).fetchall():
        if account_ids is not None and a["id"] not in account_ids:
            continue
        got = _statement_closing(conn, a["id"])
        if not got:
            continue
        amount, as_of = got
        last = conn.execute("SELECT MAX(as_of) FROM balances WHERE account_id = ?", (a["id"],)).fetchone()[0]
        if last and last >= as_of:
            continue
        set_balance_for(conn, a["id"], amount, as_of, None, None, STATEMENT_NOTE + as_of)
        out.append(f"{a['label']}: {amount:,.2f} as of {as_of}")
    return out


def latest(conn: sqlite3.Connection, as_of: str | None = None):
    as_of = as_of or date.today().isoformat()
    return conn.execute(
        """SELECT a.id AS account_id, a.label, a.kind, a.currency AS account_currency, a.in_wealth, a.sort_order, o.name AS owner,
                  b.as_of, b.amount, b.currency, b.note
           FROM accounts a LEFT JOIN owners o ON o.id = a.owner_id
           JOIN balances b ON b.id = (SELECT id FROM balances WHERE account_id = a.id AND as_of <= ?
                                      ORDER BY as_of DESC LIMIT 1)
           WHERE a.active = 1 AND a.kind != 'card' AND (a.closed_on IS NULL OR a.closed_on > ?)
           ORDER BY a.sort_order, a.kind, a.label""", (as_of, as_of)).fetchall()


def set_in_wealth(conn: sqlite3.Connection, shown_ids: list[int], included_ids: set[int]) -> None:
    for aid in shown_ids:
        conn.execute("UPDATE accounts SET in_wealth = ? WHERE id = ?", (1 if aid in included_ids else 0, aid))
    audit(conn, "set_in_wealth", "account", None, f"{len(included_ids)} of {len(shown_ids)} counted")
    conn.commit()


def net_worth(conn: sqlite3.Connection, as_of: str | None = None, in_currency: str = "ILS",
              owner: str | None = None, everything: bool = False) -> dict:
    """Accounts you switched off on the Wealth page are left out unless everything=True."""
    as_of = as_of or date.today().isoformat()
    total, lines = 0.0, []
    for r in latest(conn, as_of):
        if owner and r["owner"] != owner:
            continue
        if not everything and not r["in_wealth"]:
            continue
        value = fx.convert_asset(conn, r["amount"], r["currency"], in_currency, as_of)
        total += value
        lines.append({"account": r["label"], "order": r["sort_order"], "kind": r["kind"], "owner": r["owner"],
                      "as_of": r["as_of"], "native": r["amount"], "currency": r["currency"], "value": value})
    return {"as_of": as_of, "currency": in_currency, "total": total, "lines": lines}


def stale(conn: sqlite3.Connection, today: str, days: int = STALE_DAYS):
    cutoff = (date.fromisoformat(today) - timedelta(days=days)).isoformat()
    return [r for r in latest(conn, today) if r["as_of"] < cutoff]


def balances_due(conn: sqlite3.Connection, today: str) -> tuple[bool, str | None]:
    """Due when no balance has been entered for about two months (or ever)."""
    row = conn.execute(
        """SELECT MAX(b.as_of) FROM balances b JOIN accounts a ON a.id = b.account_id
           WHERE a.kind != 'bank'""").fetchone()
    last = row[0]
    if last is None:
        return True, None
    return (date.fromisoformat(today) - date.fromisoformat(last)).days > DUE_DAYS, last


def fold_count(conn: sqlite3.Connection) -> int | None:
    """How many accounts (from the top of your order) are always shown. The rest appear only when expanded. None: show all."""
    row = conn.execute("SELECT value FROM settings WHERE key = 'balances_fold'").fetchone()
    return int(row[0]) if row and row[0].isdigit() else None


def set_arrangement(conn: sqlite3.Connection, ordered_ids: list[int], above: int) -> None:
    """Save the order you dragged accounts into, and where the 'only shown when expanded' line sits."""
    for n, aid in enumerate(ordered_ids, start=1):
        conn.execute("UPDATE accounts SET sort_order = ? WHERE id = ?", (n, aid))
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('balances_fold', ?)", (str(max(0, min(above, len(ordered_ids)))),))
    audit(conn, "accounts_arranged", "account", None, f"{len(ordered_ids)} accounts, {above} always shown")
    conn.commit()


def pending(conn: sqlite3.Connection, today: str, days: int = STALE_DAYS):
    """Every account that needs a typed balance, with its latest value (or None): the monthly to-do list."""
    cutoff = (date.fromisoformat(today) - timedelta(days=days)).isoformat()
    latest_by = {r["account_id"]: r for r in latest(conn, today)}
    out = []
    for a in conn.execute("""SELECT a.id, a.label, a.kind, a.currency, o.name AS owner FROM accounts a
                             LEFT JOIN owners o ON o.id = a.owner_id
                             WHERE a.active = 1 AND a.kind != 'card' AND a.issuer NOT IN ('sheet','cash') AND (a.closed_on IS NULL OR a.closed_on > ?)
                             ORDER BY a.sort_order, o.name, a.kind, a.label""", (today,)):
        l = latest_by.get(a["id"])
        out.append({"account": a, "latest": l, "current": bool(l and l["as_of"] >= cutoff),
                    "this_month": bool(l and l["as_of"][:7] == today[:7])})
    fold = fold_count(conn)
    for n, item in enumerate(out):
        item["folded"] = fold is not None and n >= fold
    return out
