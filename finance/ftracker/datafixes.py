"""One-time corrections to your own data, listed in a data_fixes.json file next to the program.

Each entry has an id and is applied once (the id is remembered), after a backup of your database is made.
Actions: card_payer, transfer_rule, incoming_from, set_card_basis, clean_descriptions, add_account, set_owner, activate_account, set_balance, move_merchant, propose_rule, resuggest, rename_account, close_account, delete_account, merge_accounts, set_balances, rename_category, add_category, add_rule, delete_rule, recategorize_line.
"""
import json
import sqlite3
import traceback
from datetime import date, timedelta
from pathlib import Path

from . import accounts, balances, categorize
from .backup import make_backup
from .config import Home
from .db import audit

FILE = "data_fixes.json"


def _entries(app_dir: Path) -> list[dict]:
    path = app_dir / FILE
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except ValueError:
        return []
    return [e for e in data if isinstance(e, dict) and e.get("id") and e.get("action")]


def _done(conn: sqlite3.Connection, fix_id: str) -> bool:
    return conn.execute("SELECT 1 FROM settings WHERE key = ?", (f"datafix:{fix_id}",)).fetchone() is not None


def pending(conn: sqlite3.Connection, app_dir: Path) -> list[dict]:
    return [e for e in _entries(app_dir) if not _done(conn, e["id"])]


_QUOTES = str.maketrans({"״": '"', "”": '"', "“": '"', "׳": "'", "’": "'", "‘": "'"})


def _same_name(s: str) -> str:
    """Hebrew names are typed with different quote marks (מח"ר or מח״ר): treat them as the same name."""
    return " ".join(s.translate(_QUOTES).split())


def _account(conn, label: str):
    row = conn.execute("SELECT id FROM accounts WHERE label = ? ORDER BY active DESC, id LIMIT 1", (label,)).fetchone()
    if row:
        return row
    want = _same_name(label)
    for r in conn.execute("SELECT id, label FROM accounts ORDER BY active DESC, id"):
        if _same_name(r["label"]) == want:
            return conn.execute("SELECT id FROM accounts WHERE id = ?", (r["id"],)).fetchone()
    return None


def _run(conn: sqlite3.Connection, e: dict, today: date) -> str:
    action = e["action"]
    if action == "rename_category":
        if not conn.execute("SELECT 1 FROM categories WHERE name = ?", (e["category"],)).fetchone():
            return f"skipped: no category called {e['category']}"
        categorize.rename_category(conn, e["category"], e["to"])
        return f"category {e['category']} renamed to {e['to']}"
    if action == "add_category":
        if conn.execute("SELECT 1 FROM categories WHERE name = ?", (e["name"],)).fetchone():
            return f"category {e['name']} already exists"
        conn.execute("INSERT INTO categories (name, parent_id, kind, neutral) VALUES (?, NULL, ?, 0)", (e["name"], e.get("kind", "expense")))
        conn.commit()
        return f"category {e['name']} added"
    if action == "merge_categories":
        # Fold same-meaning categories into one, whatever state their lines are in (a data fix is trusted, after a backup).
        dst = conn.execute("SELECT id FROM categories WHERE name = ?", (e["into"],)).fetchone()
        if not dst:
            return f"skipped: no category called {e['into']}"
        from .seed import CATEGORIES
        builtin = {c[0] for c in CATEGORIES}
        done = []
        for name in e["from_any"]:
            src = conn.execute("SELECT id FROM categories WHERE name = ?", (name,)).fetchone()
            if not src or src["id"] == dst["id"]:
                continue
            lines = conn.execute("UPDATE transactions SET category_id = ? WHERE category_id = ?", (dst["id"], src["id"])).rowcount
            conn.execute("UPDATE rules SET category_id = ? WHERE category_id = ?", (dst["id"], src["id"]))
            if name not in builtin:
                conn.execute("UPDATE categories SET parent_id = NULL WHERE parent_id = ?", (src["id"],))
                conn.execute("DELETE FROM categories WHERE id = ?", (src["id"],))
            done.append(f"{name} ({lines} lines)")
        categorize.sync_kinds(conn, dst["id"])               # the moved lines become transfers, so pairing and destinations treat them as such
        conn.commit()
        return ("merged into " + e["into"] + ": " + ", ".join(done)) if done else f"nothing to merge into {e['into']}"
    if action == "delete_rule":
        from .normalize import norm_description
        n = conn.execute("DELETE FROM rules WHERE source = 'user' AND pattern = ?", (norm_description(e["pattern"]),)).rowcount
        conn.commit()
        return f"rule {e['pattern']} removed" if n else f"skipped: no rule for {e['pattern']}"
    if action == "recategorize_line":
        from .normalize import norm_description
        ids = [r[0] for r in conn.execute(
            """SELECT id FROM transactions WHERE description_norm = ? AND txn_date = ? AND ABS(amount - ?) < 0.005""",
            (norm_description(e["description"]), e["date"], float(e["amount"])))]
        if not ids:
            return f"skipped: payment {e['description']} on {e['date']} not found"
        categorize.approve(conn, ids, e["category"], learn=False)
        return f"{e['description']} ({e['date']}) moved to {e['category']}"
    if action in ("incoming_from", "transfer_rule"):
        from .normalize import norm_description
        acct = _account(conn, e["account"])
        cat = conn.execute("SELECT id FROM categories WHERE name = ?", (e.get("category", "Internal transfer"),)).fetchone()
        if not acct or not cat:
            return f"skipped: no account {e['account']} or category"
        pat = norm_description(e["pattern"])
        direction = e.get("direction", "in" if action == "incoming_from" else None)
        conn.execute("DELETE FROM rules WHERE source = 'user' AND pattern = ? AND COALESCE(direction, '') = ?", (pat, direction or ""))
        conn.execute("""INSERT INTO rules (source, pattern, direction, account_kind, category_id, set_kind, counterparty_account_id, auto_approve, priority, note, created_at)
                        VALUES ('user', ?, ?, 'bank', ?, 'transfer', ?, 1, ?, ?, ?)""",
                     (pat, direction, cat["id"], acct[0], 1000 + len(pat), f"transfers with {e['account']}", date.today().isoformat()))
        sign = {"in": "AND amount > 0", "out": "AND amount < 0"}.get(direction, "")
        n = conn.execute(f"UPDATE transactions SET counterparty_account_id = ? WHERE description_norm LIKE ? {sign} AND kind = 'transfer'",
                         (acct[0], f"%{pat}%")).rowcount
        categorize.apply_rules_to_proposed(conn)
        conn.commit()
        return f"transfers matching {e['pattern']} are marked as with {e['account']} ({n} lines)"
    if action == "card_payer":
        card, payer = _account(conn, e["card"]), _account(conn, e["payer"])
        if not card or not payer:
            return f"skipped: no account {e['card']} or {e['payer']}"
        accounts.set_card_payer(conn, card[0], str(payer[0]))
        return f"{e['card']} is paid from {e['payer']}"
    if action == "set_card_basis":
        from . import booking
        n = booking.set_basis(conn, e["basis"])
        return f"card purchases now count in the month of {'purchase' if e['basis'] == 'purchase' else 'billing'} ({n} moved)"
    if action == "clean_descriptions":
        from .normalize import norm_description
        from .parsers.base import strip_type
        n = 0
        for r in conn.execute("SELECT id, description FROM transactions").fetchall():
            new, kind = strip_type(r["description"])
            if kind and new != r["description"]:
                conn.execute("UPDATE transactions SET description = ?, description_norm = ?, detail = TRIM(? || ' ' || COALESCE(detail, '')) WHERE id = ?",
                             (new, norm_description(new), kind, r["id"]))
                n += 1
        conn.commit()
        categorize.resuggest(conn)
        conn.commit()
        return f"{n} payment name(s) cleaned of the charge type"
    if action == "add_account":
        if _account(conn, e["label"]):
            return f"account {e['label']} already exists"
        kind, owner, currency = e.get("kind"), e.get("owner"), e.get("currency", "ILS")
        if e.get("like"):                                       # same type, owner and currency as an account you already have
            twin = conn.execute("SELECT a.kind, a.currency, o.name AS owner FROM accounts a LEFT JOIN owners o ON o.id = a.owner_id "
                                "WHERE a.label = ? ORDER BY a.active DESC, a.id LIMIT 1", (e["like"],)).fetchone()
            if twin:
                kind, currency = kind or twin["kind"], e.get("currency") or twin["currency"]
                owner = owner or twin["owner"]
        accounts.add_account(conn, kind or "savings", "manual", e["label"], owner, currency)
        return f"account {e['label']} added"
    if action == "set_owner":
        acct = _account(conn, e["label"])
        if not acct:
            return f"skipped: no account called {e['label']}"
        conn.execute("UPDATE accounts SET owner_id = ? WHERE id = ?", (accounts.owner_id(conn, e["owner"]), acct[0]))
        conn.commit()
        return f"{e['label']} now belongs to {e['owner']}"
    if action == "close_account":
        acct = _account(conn, e["label"])
        if not acct:
            return f"skipped: no account called {e['label']}"
        on = e.get("on")
        if not on:                                              # default: the day after its newest statement, so every statement it did have is still expected
            last = conn.execute("SELECT MAX(billing_date) FROM statements WHERE account_id = ?", (acct[0],)).fetchone()[0]
            on = (date.fromisoformat(last) + timedelta(days=1)).isoformat() if last else date.today().isoformat()
        accounts.close_account(conn, acct[0], on)
        return f"{e['label']} closed from {on}: no more statements are asked for"
    if action == "activate_account":
        acct = _account(conn, e["label"])
        if not acct:
            return f"skipped: no account called {e['label']}"
        conn.execute("UPDATE accounts SET active = 1, closed_on = NULL WHERE id = ?", (acct[0],))
        conn.commit()
        return f"{e['label']} is in use again"
    if action == "set_balance":
        acct = _account(conn, e["label"])
        if not acct:
            return f"skipped: no account called {e['label']}"
        balances.set_balance_for(conn, acct[0], float(e["amount"]), e["as_of"], e.get("currency"))
        return f"{e['label']}: {float(e['amount']):,.2f} on {e['as_of']}"
    if action == "move_merchant":
        from .normalize import norm_description
        pat = f"%{norm_description(e['pattern'])}%"
        cat = conn.execute("SELECT id FROM categories WHERE name = ?", (e["category"],)).fetchone()
        if not cat:
            return f"skipped: no category called {e['category']}"
        ids = [r[0] for r in conn.execute(
            """SELECT t.id FROM transactions t JOIN batches b ON b.id = t.batch_id
               WHERE t.description_norm LIKE ? AND t.category_id != ? AND b.status != 'committed'""", (pat, cat["id"]))]
        if ids:
            categorize.approve(conn, ids, e["category"], learn=False)
        return f"{len(ids)} payment(s) of {e['pattern']} moved to {e['category']}"
    if action == "propose_rule":
        from .normalize import norm_description
        cat = conn.execute("SELECT id FROM categories WHERE name = ?", (e["category"],)).fetchone()
        if not cat:
            return f"skipped: no category called {e['category']}"
        pat = norm_description(e["pattern"])
        conn.execute("INSERT INTO rules (source, pattern, category_id, auto_approve, priority, created_at) VALUES ('builtin', ?, ?, 0, ?, ?)",
                     (pat, cat["id"], len(pat), date.today().isoformat()))
        categorize.apply_rules_to_proposed(conn)
        return f"suggestion rule added: {e['pattern']} -> {e['category']}"
    if action == "resuggest":
        n = categorize.resuggest(conn)
        conn.commit()
        return f"{n} waiting payment(s) got a suggestion"
    if action == "add_rule":
        if e.get("set_kind") or e.get("direction"):
            categorize.add_user_rule(conn, e["pattern"], e["category"], e.get("set_kind"), e.get("direction"))
            conn.commit()
        else:
            categorize.add_rule_from_form(conn, e["pattern"], e["category"], e.get("mode", "expense"))
        return f"rule added: {e['pattern']} -> {e['category']}"
    acct = _account(conn, e.get("label") or e.get("from") or "")
    if action == "merge_accounts":
        dst = _account(conn, e["into"])
        if acct and dst:
            accounts.merge_accounts(conn, acct[0], dst[0])
            return f"{e['from']} merged into {e['into']}"
        return f"skipped: {e['from']} or {e['into']} not found"
    if not acct:
        return f"skipped: no account called {e.get('label')}"
    if action == "rename_account":
        accounts.rename_account(conn, acct[0], e["to"])
        return f"{e['label']} renamed to {e['to']}"
    if action == "close_account":
        on = today.isoformat() if e.get("on") in (None, "today") else e["on"]
        accounts.close_account(conn, acct[0], on)
        return f"{e['label']} closed on {on} (history kept)"
    if action == "delete_account":
        accounts.delete_account(conn, acct[0])
        return f"{e['label']} deleted"
    if action == "set_balances":
        n = accounts.set_all_balances(conn, acct[0], float(e["amount"]), e["currency"])
        return f"{e['label']}: every balance set to {float(e['amount']):,.0f} {e['currency'].upper()} ({n} dates)"
    return f"skipped: unknown action {action}"


def apply(conn: sqlite3.Connection, home: Home, app_dir: Path, today: date | None = None) -> list[str]:
    todo = pending(conn, app_dir)
    if not todo:
        return []
    today = today or date.today()
    try:
        make_backup(conn, home, "before-data-fixes")
    except Exception:
        print(traceback.format_exc())
    lines = []
    from . import reconcile
    for e in todo:
        try:
            lines.append(_run(conn, e, today))
        except Exception as exc:
            print(traceback.format_exc())
            lines.append(f"{e['id']} failed: {exc}")
            continue
        conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (f"datafix:{e['id']}", date.today().isoformat()))
        audit(conn, "data_fix", "settings", None, lines[-1])
        conn.commit()
    reconcile.resolve_stale(conn)
    conn.commit()
    # show what changed on the Home page, in the same notice as the first-start summary
    row = conn.execute("SELECT value FROM settings WHERE key = 'seed_summary'").fetchone()
    notice = json.loads(row[0]) if row else []
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('seed_summary', ?)",
                 (json.dumps(notice + ["Corrections applied: " + "; ".join(lines)], ensure_ascii=False),))
    conn.commit()
    return lines
