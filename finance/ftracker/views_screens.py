"""Balances from a screenshot, with the picture beside what was read from it."""
import sqlite3
from html import escape as esc
from pathlib import Path
from urllib.parse import quote

from . import ocr, screens, screens_txns, watchfolder
from .charts import money
from .config import Home
from .views import Ctx, _form, dmy, layout


def _accounts(conn: sqlite3.Connection, today: str):
    return conn.execute(
        """SELECT a.id, a.label, a.currency, a.kind, o.name AS owner,
                  (SELECT b.amount FROM balances b WHERE b.account_id = a.id ORDER BY b.as_of DESC LIMIT 1) AS last,
                  (SELECT b.as_of FROM balances b WHERE b.account_id = a.id ORDER BY b.as_of DESC LIMIT 1) AS last_on
           FROM accounts a LEFT JOIN owners o ON o.id = a.owner_id
           WHERE a.active = 1 AND a.kind != 'card' AND a.issuer NOT IN ('sheet', 'cash') AND (a.closed_on IS NULL OR a.closed_on > ?)
           ORDER BY a.sort_order, o.name, a.label""", (today,)).fetchall()


def list_page(conn: sqlite3.Connection, ctx: Ctx, home: Home) -> str:
    names = screens.waiting_names(home)
    reader = _status_line() + _turn_on_card(ctx)

    def waiting(n):
        reason = screens_txns.reason_for(conn, screens.dir_of(home) / n)
        why = (f'<div class="cap" style="max-width:640px">Why it waits: {esc(reason)}</div>' if reason else
               '<div class="cap">Not read by the app yet.</div>')
        return (f'<div class="srcrow"><span dir="auto">{esc(n)}{why}</span>'
                f'<span><a class="btnlink" href="/screen/{quote(n)}">Check it</a></span></div>')
    rows = "".join(waiting(n) for n in names)
    body = ('<h1>Screenshots</h1><p class="muted">Save a screenshot of your balances, or of a list of card charges, in the same Drive folder as your statements, '
            'or drop it on the Upload page. Charge lists that add up to their own total are imported by themselves; everything else waits here, '
            'with the reason. The numbers are shown beside the picture and saved only when you approve them.</p>'
            f'<div class="card">{reader}</div><div class="card" style="margin-top:14px"><h2>Waiting for you</h2>{rows or "<p class=muted>None.</p>"}</div>')
    return layout(conn, ctx, "/screens", "Screenshots", body)


def _status_line() -> str:
    """Is text recognition on, and which language is it reading? Shown on every screenshot page, so a bad reading is never a mystery."""
    info = ocr.engine_info()
    if info["ready"] and info["hebrew"]:
        return '<p class="chip good"><b>✔</b> Text recognition is on, reading Hebrew.</p>'
    if info["ready"]:
        return (f'<p class="banner"><b>⚠ Text recognition is on, but only in {esc(info["language"] or "another language")}.</b> '
                'Hebrew names and shekel amounts are misread, so nothing from a Hebrew picture can be trusted until Hebrew text recognition is installed in Windows.'
                + (f'<br><span class="cap" dir="ltr">{esc(info["detail"])}</span>' if info.get("detail") else "") + '</p>')
    return f'<p class="banner"><b>✖ Text recognition is off.</b> {esc(info["why"])}</p>'


def _why_box(problems: list[str], reading: bool) -> str:
    """What stopped this picture from importing by itself, or a green line when nothing did."""
    if not problems:
        return ('<p class="chip good"><b>✔</b> Every check passes for this picture: it is safe to approve, and a picture like it '
                'is imported by itself.</p>') if reading else ""
    return ('<div class="banner"><b>Why this was not imported by itself</b><ul>' + "".join(f"<li>{esc(p)}</li>" for p in problems) + "</ul></div>")


def _turn_on_card(ctx: Ctx) -> str:
    """When text recognition is off (Windows only), a clear button to turn it on, right where you are stuck."""
    ready, _why = ocr.status()
    if ready or ocr.sys.platform != "win32":
        return ""
    return ('<div class="card" style="margin-bottom:12px"><h2>Let the app read the picture for you</h2>'
            '<p class="muted">Text recognition is not turned on yet, so nothing in your pictures can be read. It is a one-time step: about 10 MB '
            'downloaded from the internet. After that, charge pictures that add up to their own total are imported by themselves, balances are '
            'filled in for you to approve, and doubtful pictures open here already filled in.</p>'
            + _form(ctx, "/screens/install", '<button>Turn on text recognition</button>', "inline") + "</div>")


def _note_html(ctx: Ctx, note: str) -> str:
    return f'<p class="banner">{esc(note)}</p>' if note else ""


def review_page(conn: sqlite3.Connection, ctx: Ctx, home: Home, name: str, q: dict | None = None) -> str:
    q = q or {}
    safe = screens.safe_name(name)
    path = screens.dir_of(home) / (safe or "")
    if not safe or not path.is_file():
        return layout(conn, ctx, "/screens", "Screenshot", '<h1>Not found</h1><p><a href="/screens">Back</a></p>')
    words, note = ocr.read_words(path)
    if (words and screens_txns.looks_like(words)) or q.get("as") == "charges":
        return charges_page(conn, ctx, safe, words, note)
    found = screens.extract(words) if words else []
    seen_on = screens.find_date(words) if words else None
    if seen_on and seen_on > ctx.today:
        seen_on = None
    accts = _accounts(conn, ctx.today)
    opts = "".join(f'<option value="{a["id"]}">{esc(a["label"])}{" · " + esc(a["owner"]) if a["owner"] else ""} ({esc(a["currency"])})</option>' for a in accts)

    picks = screens.suggest_all(conn, found, ctx.today)

    def row(i, r):
        pick, how = picks[i]
        sel = opts.replace(f'value="{pick}"', f'value="{pick}" selected') if pick else opts
        shown = f'{r["amount"]:,.2f}'
        chips = ' <span class="chip">total</span>' if r["total"] else (' <span class="chip">dollars</span>' if r["currency"] == "USD" else "")
        chips += ' <span class="chip" title="Matched because the balance is close to the one you have. Check it.">guess</span>' if how == "balance" else ""
        return (f'<tr><td><input type="checkbox" name="r{i}_on" value="1"{" checked" if pick else ""} aria-label="Save"></td>'
                f'<td dir="auto"><b>{esc(r["label"] or "(no name)")}</b>{chips}<div class="cap" dir="auto">{esc(r["section"])}</div>'
                f'<input type="hidden" name="r{i}_label" value="{esc(r["label"])}"><input type="hidden" name="r{i}_section" value="{esc(r["section"])}"><input type="hidden" name="r{i}_cur" value="{r["currency"]}"></td>'
                f'<td><input name="r{i}_amount" value="{shown}" inputmode="decimal" size="12" style="text-align:right"></td>'
                f'<td><select name="r{i}_account"><option value="">choose the account…</option>{sel}</select></td></tr>')
    rows = "".join(row(i, r) for i, r in enumerate(found))
    read = (f'<table><thead><tr><th></th><th>Read from the picture</th><th>Amount</th><th>Goes to</th></tr></thead><tbody>{rows}</tbody></table>'
            if rows else '<p class="muted">Nothing could be read automatically. Type the numbers you see in the list below.</p>')
    manual = "".join(
        f'<tr><td dir="auto">{esc(a["label"])}{" · " + esc(a["owner"]) if a["owner"] else ""}</td><td class="n cap">{money(a["last"], a["currency"]) if a["last"] is not None else "–"}'
        f'<br>{esc(dmy(a["last_on"])) if a["last_on"] else ""}</td><td><input name="m_{a["id"]}" inputmode="decimal" size="12" style="text-align:right" placeholder="{esc(a["currency"])}"></td></tr>'
        for a in accts)
    form = _form(ctx, "/screens/approve",
                 f'<input type="hidden" name="image" value="{esc(safe)}"><input type="hidden" name="n" value="{len(found)}">'
                 f'<p><label>Date of these balances <input type="date" name="as_of" value="{esc(seen_on or ctx.today)}"></label>'
                 f'{" <span class=cap>read from the picture</span>" if seen_on else ""}</p>{read}'
                 f'<details style="margin-top:12px"{"" if rows else " open"}><summary><b>Type balances yourself</b> <span class="cap">for accounts that were not read</span></summary>'
                 f'<table><thead><tr><th>Account</th><th class="n">Last value</th><th>New value</th></tr></thead><tbody>{manual}</tbody></table></details>'
                 '<p class="row" style="margin-top:12px"><button>Approve and save the ticked balances</button> '
                 f'<button class="quiet" formaction="/screens/skip">Not now, I am done with this picture</button></p>')
    notice = _status_line() + _note_html(ctx, note)
    notice += _turn_on_card(ctx)
    notice += (f'<p class="cap">Balance pictures always wait for your approval: matching a balance to the right account involves a guess.</p>'
               f'<p class="cap">Is this a list of card charges, not balances? <a href="/screen/{quote(safe)}?as=charges">Read it as charges</a>.</p>')
    return layout(conn, ctx, "/screens", "Screenshot",
                  f'<p><a href="/screens">← Screenshots</a></p><h1>Check the numbers against the picture</h1>{notice}'
                  f'<div class="shotgrid"><div class="shotimg"><a href="/screens/file/{esc(safe)}" target="_blank" rel="noopener">'
                  f'<img src="/screens/file/{esc(safe)}" alt="Your screenshot"></a><p class="cap">Click the picture to open it larger.</p></div>'
                  f'<div class="card">{form}</div></div>')


ISSUER_CHOICES = (("isracard", "Isracard"), ("amex", "American Express"), ("cal", "Cal"), ("max", "Max"))
CHARGES_JS = r"""<script>(function(){var f=document.getElementById('chg');if(!f)return;
function num(v){v=(v||'').replace(/[\u200e\u200f₪$,\s]/g,'');var p=/^\((.*)\)$/.exec(v);if(p)v='-'+p[1];var x=parseFloat(v);return isNaN(x)?null:x;}
function check(){var sum=0,bad=0;f.querySelectorAll('tr.chg').forEach(function(r){var on=r.querySelector('.on').checked;if(!on)return;
var a=num(r.querySelector('.amt').value);var d=r.querySelector('.dt').value;if(a===null||!d)bad++;else sum+=a;});
var t=num(f.querySelector('[name=stated]').value);var out=document.getElementById('sumline');
var msg='Ticked lines add up to ₪'+sum.toFixed(2);var cls='cap';
if(t!==null){var diff=Math.round((sum-t)*100)/100;msg+=' · the picture says ₪'+t.toFixed(2)+(diff===0?' · ✔ they match':' · ✖ differ by ₪'+diff.toFixed(2));cls=diff===0?'chip good':'banner';}
else{msg+=' · type the total the picture shows, to check';}
if(bad)msg+=' · '+bad+' ticked line(s) still need a date or an amount';out.className=cls;out.textContent=msg;}
f.addEventListener('input',check);f.addEventListener('change',check);check();
f.addEventListener('submit',function(e){var bad=0;f.querySelectorAll('tr.chg').forEach(function(r){if(!r.querySelector('.on').checked)return;
if(num(r.querySelector('.amt').value)===null||!r.querySelector('.dt').value)bad++;});
if(bad){e.preventDefault();alert(bad+' ticked line(s) need a date and an amount. Fill them in, or untick them.');}});})();</script>"""


def charges_page(conn: sqlite3.Connection, ctx: Ctx, safe: str, words: list | None, note: str) -> str:
    """Card charges read from a screenshot, beside the picture: fix anything, then approve. Nothing is saved before that."""
    got = screens_txns.read(words) if words else {"card_text": "", "last4": None, "product": "", "stated_total": None, "lines": []}
    lines = got["lines"] or [{"description": "", "amount": None, "date": None, "note": "", "flags": []} for _ in range(25)]
    last4 = got["last4"] or ""
    issuer = screens_txns.guess_issuer(conn, last4, got["card_text"]) or "isracard"
    billing = screens_txns.guess_billing(conn, last4, [ln["date"] for ln in got["lines"]])
    opts = "".join(f'<option value="{k}"{" selected" if k == issuer else ""}>{esc(v)}</option>' for k, v in ISSUER_CHOICES)
    flagged = sum(1 for ln in got["lines"] if ln["flags"])

    def row(i, ln):
        flags = f'<div class="cap" style="color:var(--warning,#b45309)">{esc("; ".join(ln["flags"]))}</div>' if ln["flags"] else ""
        amount = "" if ln["amount"] is None else f'{ln["amount"]:.2f}'
        return (f'<tr class="chg"><td><input type="checkbox" class="on" name="r{i}_on" value="1" checked aria-label="Save"></td>'
                f'<td><input type="date" class="dt" name="r{i}_date" value="{ln["date"].isoformat() if ln["date"] else ""}"></td>'
                f'<td><input name="r{i}_name" value="{esc(ln["description"])}" dir="auto" style="width:100%;min-width:150px">{flags}'
                f'<input name="r{i}_note" value="{esc(ln["note"])}" dir="auto" placeholder="notes (standing order, instalment 3 of 11…)" style="width:100%;font-size:12px"></td>'
                f'<td><input class="amt" name="r{i}_amount" value="{amount}" inputmode="decimal" size="9" style="text-align:right"></td></tr>')
    rows = "".join(row(i, ln) for i, ln in enumerate(lines))
    stated = "" if got["stated_total"] is None else f'{got["stated_total"]:.2f}'
    intro = ('<p class="muted">The charges were read from the picture. Text recognition is not perfect, so compare each line with the picture: '
             'a shekel sign is sometimes read as a digit, and a minus or a date can go missing. Fix what is wrong, untick what is not a charge, '
             'and the line under the table tells you when everything adds up to the total on the picture.</p>')
    if not got["lines"]:
        intro = ('<p class="muted">Nothing could be read automatically. Type the charges you see in the picture: '
                 'a charge is a positive amount, a refund is negative. Empty lines are ignored.</p>')
    form = _form(ctx, "/screens/charges/approve",
                 f'<input type="hidden" name="image" value="{esc(safe)}"><input type="hidden" name="n" value="{len(lines)}">{intro}'
                 f'<p class="row"><label>Card company <select name="issuer">{opts}</select></label> '
                 f'<label>Last 4 digits <input name="last4" value="{esc(last4)}" maxlength="4" size="5" inputmode="numeric" required></label> '
                 f'<label>Billed on <input type="date" name="billing" value="{billing.isoformat() if billing else ""}" required></label> '
                 f'<label>Total on the picture <input name="stated" value="{stated}" inputmode="decimal" size="10" placeholder="optional"></label></p>'
                 + (f'<p class="cap">Billing date guessed from this card\'s usual billing day. Check it.</p>' if billing else
                    '<p class="cap">Type the date this list will be billed (the card\'s charge date).</p>')
                 + f'<div id="sumline" class="cap" role="status"></div>'
                 + (f'<p class="banner">{flagged} line(s) have something to check, shown under their name.</p>' if flagged else "")
                 + f'<table><thead><tr><th></th><th>Date</th><th>Charge</th><th>Amount ₪</th></tr></thead><tbody>{rows}</tbody></table>'
                 '<p class="row" style="margin-top:12px"><button>Approve and save the ticked charges</button> '
                 f'<button class="quiet" formaction="/screens/skip" formnovalidate>Not now, I am done with this picture</button></p>', "")
    form = form.replace('<form method="post"', '<form id="chg" method="post"', 1)
    if not words:
        problems = [f"The picture could not be read: {note or 'no text was found'}"]
    elif not got["lines"]:
        problems = ["No charges were found in the text that was read. This may not be a list of card charges."]
    else:
        problems = screens_txns.reasons(conn, got)
    notice = _status_line() + _note_html(ctx, note) + _why_box(problems, bool(words and got["lines"]))
    notice += _turn_on_card(ctx)
    title = f'Charges on {esc(got["card_text"])}' if got["card_text"] else "Card charges"
    return layout(conn, ctx, "/screens", "Screenshot",
                  f'<p><a href="/screens">← Screenshots</a></p><h1>{title}</h1>{notice}'
                  f'<div class="shotgrid"><div class="shotimg"><a href="/screens/file/{esc(safe)}" target="_blank" rel="noopener">'
                  f'<img src="/screens/file/{esc(safe)}" alt="Your screenshot"></a><p class="cap">Click the picture to open it larger.</p></div>'
                  f'<div class="card">{form}</div></div>{CHARGES_JS}')
