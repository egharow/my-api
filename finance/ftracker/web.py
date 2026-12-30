"""The local dashboard. Serves on this computer only unless you ask for --lan (then a PIN is required)."""
import hashlib
import hmac
import json
import os
import sqlite3
import re
import secrets
import sys
import threading
import time
import webbrowser
from pathlib import Path
from dataclasses import dataclass, field
from datetime import date
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, unquote, urlparse

from . import alerts, appmode, errorlog, booking, ocr, balances, categorize, budgets, cash, closing, cloudbackup, commits, datafixes, firstrun, fx, goals, importer, sheet_import, screens, sheetsync, phone_cloud, starter, summary, trips, watchfolder, uploads, views, views_home, views_budget, views_close, views_files, views_overview, views_recurring, views_screens, views_setup, views_transactions, views_sim, views_trips, views_year, views_trends, views_check, checks, splits, regulars, servermode, driveserver, leftovers, screens_txns
from . import accounts as accounts_mod
from . import discrepancies as dx
from .config import Home, migrate_legacy
from .db import connect

PHONE_PAGES = {"/", "/spending", "/trends", "/wealth", "/networth", "/health", "/ping"}
LOCAL_HOSTS = {"localhost", "127.0.0.1", "[::1]", "::1"}
CSP = ("default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; "
       "form-action 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'")
UPLOAD_PATHS = {"/upload", "/history/upload", "/screens/upload"}
TOKEN_RE = re.compile(r"^[0-9a-f]{16}$")


@dataclass
class Response:
    status: int
    body: bytes
    headers: list[tuple[str, str]] = field(default_factory=list)


def _html(status: int, text: str, extra=None) -> Response:
    return Response(status, text.encode("utf-8"), [("Content-Type", "text/html; charset=utf-8")] + (extra or []))


LOADING_PAGE = ("<!doctype html><meta charset=utf-8><meta http-equiv=refresh content=2><title>Finance · loading</title>"
                "<body style='font:16px system-ui;max-width:460px;margin:80px auto;text-align:center'>"
                "<h2>Loading your data…</h2><p>The first start, and the first start after an update, can take about a minute. Then it opens by itself.</p>"
                "<script>fetch('/ping').catch(function(){})</script>")


class App:
    def __init__(self, home: Home, pin: str | None = None, lan: bool = False, today: str | None = None,
                 app_dir: Path | None = None, watchdog: "appmode.Watchdog | None" = None, clock=time.time,
                 phone_pin: str | None = None, port: int = 8765, server: bool = False, allow_hosts: tuple = ()):
        self.home, self.pin, self.lan, self.fixed_today = home, pin, lan, today
        self.server = server                      # server mode: always-on machine, a named sign-in per person, full access once signed in
        self.allow_hosts = {h.lower() for h in allow_hosts}
        self.lockout = servermode.Lockout(clock)
        self._server_key: bytes | None = None
        self.phone = bool(phone_pin)              # phone mode: this computer is unrestricted, other devices need the PIN and may only look
        if self.phone:
            self.pin, self.lan = phone_pin, True
        self.port = port
        self._fails: dict[str, tuple[int, float]] = {}
        self._push_timer: threading.Timer | None = None
        self.csrf = secrets.token_urlsafe(24)
        self._secret = secrets.token_bytes(32)
        self.app_dir = app_dir or appmode.app_dir()
        self.watchdog, self.clock, self.active = watchdog, clock, 0
        self.shutdown = None                      # set by serve(); closes the server
        self.loading = False                      # True while the starting data is being loaded in the background

    def _json(self, status: int, obj: dict) -> Response:
        return Response(status, json.dumps(obj).encode("utf-8"), [("Content-Type", "application/json")])

    def _today(self) -> str:
        return self.fixed_today or date.today().isoformat()

    def _auth_token(self) -> str:
        return hmac.new(self._secret, (self.pin or "").encode(), hashlib.sha256).hexdigest()

    def handle(self, method: str, raw_path: str, headers: dict, body: bytes = b"") -> Response:
        headers = {k.lower(): v for k, v in headers.items()}
        host = headers.get("host", "").rsplit(":", 1)[0] if not headers.get("host", "").startswith("[") else headers["host"].split("]")[0] + "]"
        client = headers.get("x-client-ip", "")
        remote = bool(client) and client not in ("127.0.0.1", "::1")
        if self.server:
            if self.allow_hosts and host.lower() not in self.allow_hosts and host not in LOCAL_HOSTS:
                return _html(421, "<h1>Wrong host</h1>")
        elif (not self.lan or (self.phone and not remote)) and host not in LOCAL_HOSTS:
            return _html(421, "<h1>Wrong host</h1>")         # blocks DNS-rebinding style access
        cookies = SimpleCookie(headers.get("cookie", ""))
        url = urlparse(raw_path)
        path, q = url.path, {k: v[-1] for k, v in parse_qs(url.query).items()}
        session_user = None
        if self.server:
            res, session_user = self._server_gate(method, path, headers, cookies, body, client)
            if res is not None:
                return res

        if self.server:
            pass                                                          # signed in above
        elif self.phone and not remote:
            pass                                                          # this computer: no PIN
        elif self.pin:
            if path == "/login" and method == "POST":
                count, until = self._fails.get(client, (0, 0.0))
                if count >= 5 and self.clock() < until:
                    return _html(429, self._login_page("Too many wrong PINs. Wait a minute."))
                form = {k: v[-1] for k, v in parse_qs(body.decode("utf-8")).items()}
                if hmac.compare_digest(form.get("pin", ""), self.pin):
                    self._fails.pop(client, None)
                    return Response(303, b"", [("Location", "/"), ("Set-Cookie", f"auth={self._auth_token()}; HttpOnly; SameSite=Strict; Path=/")])
                self._fails[client] = (count + 1, self.clock() + 60)
                return _html(403, self._login_page("Wrong PIN."))
            if not (cookies.get("auth") and hmac.compare_digest(cookies["auth"].value, self._auth_token())):
                return _html(401, self._login_page())
        if remote and self.phone and not (method == "GET" and path in PHONE_PAGES):
            return _html(403, "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
                              "<body style='font:16px system-ui;max-width:420px;margin:60px auto;padding:0 16px'><h2>View only</h2>"
                              "<p>From a phone you can look at the Overview and Wealth. Changes are made on the computer.</p><p><a href='/'>Back to the overview</a></p>")

        if path == "/health":      # for the launcher: is the app up, and has a window actually loaded it?
            seen = bool(self.watchdog and self.watchdog.last_ping is not None)
            return self._json(200, {"app": appmode.APP_ID, "ok": True, "page_seen": seen})
        if path == "/ping":
            if self.watchdog:
                self.watchdog.ping(self.clock())
            return self._json(200, {"app": appmode.APP_ID, "ok": True})
        if self.loading:
            return _html(200, LOADING_PAGE)
        if method == "POST" and path in UPLOAD_PATHS:
            return self._upload(path, headers, body)

        self.active += 1
        conn = connect(self.home.db_path)
        try:
            owners = [r[0] for r in conn.execute("SELECT name FROM owners ORDER BY name")]
            who = unquote(cookies["who"].value) if cookies.get("who") else (owners[0] if owners else "")
            if session_user and session_user in owners:
                who = session_user                         # signed in as Ely: payments you change are yours
            flash = unquote(cookies["flash"].value) if cookies.get("flash") else ""
            ctx = views.Ctx(today=self._today(), who=who, csrf=self.csrf, owners=owners,
                            flash=flash.split("|", 1)[-1] if flash else "", flash_kind="err" if flash.startswith("err|") else "ok",
                            inbox_count=sum(1 for p in self.home.inbox.iterdir() if p.is_file()) if self.home.inbox.exists() else 0,
                            data_root=str(self.home.root), starter=starter.find(self.app_dir) is not None, can_shortcut=appmode.WINDOWS,
                            readonly=remote and self.phone, server=self.server, user=session_user or "", closed=frozenset(closing.closed_months(conn)), tags=tuple((t['id'], t['name']) for t in trips.all_tags(conn)), screens_waiting=tuple(screens.waiting_names(self.home)))
            ph = conn.execute("SELECT value FROM settings WHERE key = 'phone_pin'").fetchone()
            if ph and conn.execute("SELECT value FROM settings WHERE key = 'phone_access'").fetchone():
                ip = appmode.lan_address()
                ctx.phone_pin = ph[0]
                ctx.phone_url = f"http://{ip}:{self.port}/" if ip else ""
                ts = appmode.tailscale_address()
                ctx.phone_anywhere = f"http://{ts}:{self.port}/" if ts else ""
            if method == "POST":
                res = self._post(conn, ctx, path, headers, body)
                if res.status in (200, 303) and not path.startswith("/phone/cloud"):
                    self._schedule_push()
                return res
            if path in ("/", "/balances", "/wealth") and not self.fixed_today:
                try:
                    fx.ensure_fresh(conn, self._today())      # at most every few hours; offline is fine
                except Exception:
                    pass
            if path in ("/", "/upload"):
                try:
                    note = watchfolder.scan(conn, self.home, date.fromisoformat(self._today()))
                except Exception:
                    import traceback
                    print(traceback.format_exc())
                    note = ""
                try:
                    again = screens_txns.retry_waiting(conn, self.home, date.fromisoformat(self._today()))
                    note = "; ".join(x for x in (note, *again) if x)
                except Exception:
                    pass
                if note and not ctx.flash:
                    ctx.flash, ctx.flash_kind = note, "ok"
                try:
                    cloudbackup.maybe_run(conn, self.home)
                except Exception:
                    pass
            res = self._get(conn, ctx, path, q)
            if flash:
                res.headers.append(("Set-Cookie", "flash=; Max-Age=0; Path=/"))
            return res
        finally:
            conn.close()
            self.active -= 1

    def _schedule_push(self) -> None:
        """After you change something, refresh the phone page a little later (one send for a burst of changes)."""
        if self.fixed_today:
            return
        if self._push_timer:
            self._push_timer.cancel()
        self._push_timer = threading.Timer(20.0, self.push_phone_now)
        self._push_timer.daemon = True
        self._push_timer.start()

    def push_phone_now(self) -> None:
        try:
            c = connect(self.home.db_path)
            try:
                phone_cloud.maybe_push(c, self._today())
            finally:
                c.close()
        except Exception:
            import traceback
            print(traceback.format_exc())

    def _server_gate(self, method, path, headers, cookies, body, client):
        """Server mode: who is this? Returns (response or None, signed-in name or None)."""
        conn = connect(self.home.db_path)
        try:
            if self._server_key is None:
                self._server_key = servermode.secret(conn)
            now = self.clock()
            secure = "; Secure" if headers.get("x-forwarded-proto", "").lower() == "https" else ""
            user = servermode.read_session(self._server_key, cookies["session"].value if cookies.get("session") else None, now)
            if user and user not in servermode.users(conn):
                user = None                                 # the person was removed
            if path == "/login" and method == "POST":
                origin = headers.get("origin")
                if origin and urlparse(origin).netloc != headers.get("host"):
                    return _html(403, servermode.login_page("That did not come from this page.")), None
                form = {k: v[-1] for k, v in parse_qs(body.decode("utf-8")).items()}
                name = (form.get("user") or "").strip()
                keys = ("u:" + name.lower(), "ip:" + (headers.get("x-forwarded-for", client) or "").split(",")[0].strip())
                if self.lockout.locked(*keys):
                    return _html(429, servermode.login_page("Too many wrong tries. Wait 15 minutes.")), None
                stored = servermode.users(conn).get(name)
                if servermode.verify_password(form.get("password", ""), stored):
                    self.lockout.clear(*keys)
                    tok = servermode.make_session(self._server_key, name, now)
                    return Response(303, b"", [("Location", "/"), ("Set-Cookie",
                                    f"session={tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age={servermode.SESSION_SECONDS}{secure}")]), name
                self.lockout.fail(*keys)
                return _html(403, servermode.login_page("Wrong name or password.")), None
            if path == "/health":
                return None, user
            if not user:
                if path == "/login":
                    return _html(200, servermode.login_page()), None
                return _html(401, servermode.login_page()), None
            if path == "/login":
                return Response(303, b"", [("Location", "/")]), user
            if path == "/logout" and method == "POST":
                return Response(303, b"", [("Location", "/login"), ("Set-Cookie", f"session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0{secure}")]), None
            return None, user
        finally:
            conn.close()

    def _login_page(self, msg: str = "") -> str:
        return (f"<!doctype html><meta charset=utf-8><title>Finance</title><body style='font:16px system-ui;max-width:320px;margin:60px auto'>"
                f"<h2>Finance</h2><p>{msg}</p><form method=post action=/login><input name=pin type=password placeholder=PIN autofocus> "
                f"<button>Open</button></form>")

    def _get(self, conn, ctx, path, q) -> Response:
        if path == "/":
            return _html(200, views_overview.overview_page(conn, ctx, q))
        if path == "/dashboard":
            return _html(200, views.dashboard(conn, ctx, q))
        if path == "/upload":
            return _html(200, views_home.upload_page(conn, ctx))
        if path == "/transactions":
            return _html(200, views_transactions.transactions_page(conn, ctx, q))
        if path == "/check":
            return _html(200, views_check.check_page(conn, ctx, q))
        if path == "/more":
            return _html(200, views_home.more_page(conn, ctx))
        if path in ("/spending", "/trends"):
            return _html(200, views_overview.overview_page(conn, ctx, q))
        if path in ("/wealth", "/networth"):
            return _html(200, views_home.wealth_page(conn, ctx, q))
        if path == "/files":
            return _html(200, views_files.files_page(conn, ctx))
        if path == "/favicon.ico":
            return Response(204, b"", [("Cache-Control", "max-age=86400")])
        if path == "/screens":
            return _html(200, views_screens.list_page(conn, ctx, self.home))
        if path.startswith("/screen/"):
            return _html(200, views_screens.review_page(conn, ctx, self.home, unquote(path[8:]), q))
        if path.startswith("/screens/file/"):
            name = screens.safe_name(unquote(path[14:]))
            f = screens.dir_of(self.home) / (name or "")
            if not name or not f.is_file():
                return _html(404, "<h1>Not found</h1>")
            kind = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".bmp": "image/bmp"}[f.suffix.lower()]
            return Response(200, f.read_bytes(), [("Content-Type", kind), ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff")])
        if path == "/year":
            return _html(200, views_year.year_page(conn, ctx, q))
        if path == "/recurring":
            return _html(200, views_recurring.recurring_page(conn, ctx))
        if path == "/alerts":
            return _html(200, views_recurring.alerts_page(conn, ctx))
        if path == "/trips":
            return _html(200, views_trips.trips_page(conn, ctx))
        if path.startswith("/trip/") and path[6:].isdigit():
            return _html(200, views_trips.trip_page(conn, ctx, int(path[6:]), q))
        if path == "/cash":
            return _html(200, views_trips.cash_page(conn, ctx))
        if path == "/simulator":
            return _html(200, views_sim.simulator_page(conn, ctx))
        if path == "/leftout":
            return _html(200, views_budget.left_out_page(conn, ctx))
        if path == "/budgets":
            return _html(200, views_budget.budgets_page(conn, ctx))
        if path == "/close":
            return _html(200, views_close.close_page(conn, ctx, q))
        if path == "/review":
            return _html(200, views.review(conn, ctx, q))
        if path == "/items":
            return _html(200, views.items(conn, ctx, q))
        if path.startswith("/item/") and path[6:].isdigit():
            return _html(200, views.item(conn, ctx, int(path[6:])))
        if path == "/imports":
            return _html(200, views.imports(conn, ctx))
        if path == "/balances":
            return _html(200, views.balances_page(conn, ctx, q))
        if path == "/goals":
            return _html(200, views.goals_page(conn, ctx))
        if path == "/sheet":
            return _html(200, views.sheet_page(conn, ctx))
        if path == "/setup":
            return _html(200, views_setup.setup_page(conn, ctx))
        if path == "/history":
            return self._history_page(conn, ctx, q.get("t", ""))
        return _html(404, "<h1>Not found</h1>")

    def _check_post(self, headers: dict, token: str) -> Response | None:
        origin = headers.get("origin")
        if origin and urlparse(origin).netloc != headers.get("host"):
            return self._json(403, {"error": "Blocked: request came from another site."})
        if not hmac.compare_digest(token, self.csrf):
            return self._json(403, {"error": "Reload the page and try again."})
        return None

    def _upload(self, path: str, headers: dict, body: bytes) -> Response:
        bad = self._check_post(headers, headers.get("x-csrf", ""))
        if bad:
            return bad
        try:
            files = uploads.parse_multipart(headers.get("content-type", ""), body)
        except uploads.UploadError as exc:
            return self._json(400, {"error": str(exc)})
        if not files:
            return self._json(400, {"error": "No file arrived."})
        if path == "/screens/upload":
            saved, errors = [], []
            for fl in files:
                try:
                    saved.append(screens.save_upload(self.home, fl.name, fl.data))
                except ValueError as exc:
                    errors.append(str(exc))
            autos = self._auto_pictures(saved)
            body_ = {"saved": saved} | ({"auto": list(autos.values())} if autos else {})
            return self._json(200 if saved else 400, body_ | ({"error": "; ".join(errors)} if errors else {}))
        if path == "/upload":
            pics = [fl for fl in files if Path(fl.name).suffix.lower() in screens.IMAGE_EXT]
            files = [fl for fl in files if fl not in pics]
            seen_pics = []
            for fl in pics:
                try:
                    seen_pics.append(screens.save_upload(self.home, fl.name, fl.data))
                except ValueError:
                    pass
            autos = self._auto_pictures(seen_pics)
            label = lambda n: f"{n} ({autos[n]})" if n in autos else f"{n} (screenshot, see your to-do list)"
            if pics and not files:
                return self._json(200, {"saved": [label(n) for n in seen_pics], "rejected": []})
            saved, rejected = uploads.save_to_inbox(files, self.home.inbox)
            saved += [label(n) for n in seen_pics]
            return self._json(200, {"saved": saved, "rejected": rejected})
        f = files[0]
        if not f.name.lower().endswith(".xlsx"):
            return self._json(400, {"error": "Please choose the Excel (.xlsx) file you downloaded from Google Sheets."})
        tmp = self.home.data / "tmp"
        tmp.mkdir(parents=True, exist_ok=True)
        for old in tmp.glob("history-*.xlsx"):
            if time.time() - old.stat().st_mtime > 86400:
                old.unlink(missing_ok=True)
        token = secrets.token_hex(8)
        dest = tmp / f"history-{token}.xlsx"
        dest.write_bytes(f.data)
        try:
            sheet_import.parse_workbook(dest)
        except Exception as exc:
            dest.unlink(missing_ok=True)
            return self._json(400, {"error": f"That file could not be read as your budget sheet ({exc})."})
        return self._json(200, {"token": token})

    def _auto_pictures(self, names: list[str]) -> dict[str, str]:
        """Charge screenshots that prove themselves (the lines add up to the picture's total) are imported at once."""
        out: dict[str, str] = {}
        if not names:
            return out
        conn = connect(self.home.db_path)
        try:
            for n in names:
                msg = screens_txns.try_auto(conn, self.home, n, date.fromisoformat(self._today()))
                if msg:
                    out[n] = msg
        finally:
            conn.close()
        return out

    def _history_page(self, conn, ctx, token: str) -> Response:
        if not token:
            return _html(200, views_setup.history_upload_page(conn, ctx))
        path = self.home.data / "tmp" / f"history-{token}.xlsx"
        if not TOKEN_RE.match(token) or not path.exists():
            return self._redirect("/history", "That preview has expired. Choose the file again.", err=True)
        return _html(200, views_setup.history_preview_page(conn, ctx, sheet_import.parse_workbook(path), token))

    @staticmethod
    def _auto_pass(conn, near: list[str] | None = None) -> int:
        """Re-suggest the waiting lines now that you approved more; returns how many became approved by themselves.
        With `near`, only the waiting lines that resemble what you just approved are looked at, so a click stays fast."""
        def n():
            return conn.execute("SELECT COUNT(*) FROM transactions WHERE category_status = 'approved' AND proposal_basis LIKE 'approved by itself%'").fetchone()[0]
        before = n()
        categorize.resuggest(conn, near)
        conn.commit()
        return n() - before

    def _redirect(self, to: str, msg: str = "", err: bool = False, cookies=None) -> Response:
        h = [("Location", to)]
        if msg:
            h.append(("Set-Cookie", f"flash={quote(('err|' if err else 'ok|') + msg)}; Path=/; Max-Age=30; SameSite=Strict"))
        h += cookies or []
        return Response(303, b"", h)

    def _post(self, conn, ctx, path, headers, body) -> Response:
        form = {k: v[-1] for k, v in parse_qs(body.decode("utf-8"), keep_blank_values=True).items()}
        multi = parse_qs(body.decode("utf-8"), keep_blank_values=True)
        origin = headers.get("origin")
        if origin and urlparse(origin).netloc != headers.get("host"):
            return _html(403, "<h1>Blocked: request came from another site</h1>")
        if not hmac.compare_digest(form.get("csrf", ""), self.csrf):
            return _html(403, "<h1>Blocked: reload the page and try again</h1>")
        back = urlparse(headers.get("referer", "")).path or ("/setup" if path.startswith("/setup") else "/history" if path.startswith("/history") else "/")
        who = ctx.who or "user"
        if path.startswith("/watch/"):
            back = "/upload"
        if path == "/cleanup/scraper":
            removed, failed = leftovers.remove()
            if failed:
                return self._redirect("/", f"{failed} item(s) could not be removed. Close anything using them and try again.", err=True)
            return self._redirect("/", "Saved card logins and the card scraper were removed from this computer.")
        try:
            if path == "/who":
                return self._redirect(back, cookies=[("Set-Cookie", f"who={quote(form.get('who', ''))}; Path=/; SameSite=Strict; Max-Age=31536000")])
            if path == "/approve/bulk":
                picks = []
                for raw in multi.get("sel", []):
                    try:
                        key, cat = json.loads(raw)
                        picks.append((str(key), str(cat)))
                    except (ValueError, TypeError):
                        continue
                if not picks:
                    return self._redirect("/review", "Tick at least one merchant first.", err=True)
                chosen = form.get("category", "")
                learn = form.get("learn") == "1"
                done = skipped = 0
                near: list[str] = []
                for key, cat in picks:
                    target = chosen or cat
                    if target == "Uncategorised":
                        skipped += 1
                        continue
                    ids = [r[0] for r in conn.execute(
                        """SELECT t.id FROM transactions t JOIN batches b ON b.id = t.batch_id JOIN categories c ON c.id = t.category_id
                           WHERE t.category_status = 'proposed' AND t.description_norm = ? AND c.name = ? AND b.status != 'committed'""", (key, cat))]
                    if ids:
                        near += [r[0] for r in conn.execute(f"SELECT DISTINCT description FROM transactions WHERE id IN ({','.join('?' * len(ids))})", ids)]
                        done += categorize.approve(conn, ids, target, learn=learn, actor=who)
                auto = self._auto_pass(conn, near)
                msg = f"{done} line(s) approved from {len(picks) - skipped} merchant(s)" + (" and remembered" if learn else "")
                if skipped:
                    msg += f". {skipped} had no suggestion: pick a category for them"
                if auto:
                    msg += f". {auto} more approved by themselves (merchants you have approved 3+ times)"
                return self._redirect("/review", msg, err=bool(skipped and not done))
            if path == "/check/mark":
                ids = [int(i) for i in multi.get("id", []) if i.isdigit()]
                state = form.get("state") or None
                try:
                    n = checks.mark(conn, ids, state, who, form.get("reason", ""), form.get("note", ""))
                except ValueError as exc:
                    if headers.get("x-ajax"):
                        return self._json(200, {"ok": False, "error": str(exc)})
                    return self._redirect(form.get("back", "/check"), str(exc), err=True)
                if headers.get("x-ajax"):
                    return self._json(200, {"ok": True, "changed": n})
                where = form.get("back", "/check")
                if not where.startswith("/") or where.startswith("//") or "://" in where or "\n" in where:
                    where = "/check"
                msg = {"ok": f"{n} marked as happened", "question": f"{n} flagged", None: f"{n} back to unchecked"}[state]
                return self._redirect(where, msg)
            if path == "/approve/strong":
                done = 0
                for g in conn.execute(
                        """SELECT t.description_norm AS key, c.name AS cat, MIN(t.proposal_basis) AS basis FROM transactions t
                           JOIN categories c ON c.id = t.category_id JOIN batches b ON b.id = t.batch_id
                           WHERE t.category_status = 'proposed' AND b.status != 'committed' AND c.name != 'Uncategorised'
                           GROUP BY t.description_norm, c.name""").fetchall():
                    if not views.is_strong(g["basis"]):
                        continue
                    ids = [r[0] for r in conn.execute(
                        """SELECT t.id FROM transactions t JOIN batches b ON b.id = t.batch_id JOIN categories c ON c.id = t.category_id
                           WHERE t.category_status = 'proposed' AND t.description_norm = ? AND c.name = ? AND b.status != 'committed'""", (g["key"], g["cat"]))]
                    if ids:
                        done += categorize.approve(conn, ids, g["cat"], learn=False, actor=who)
                return self._redirect("/review", f"{done} line(s) confirmed. The loose guesses are still here for you.")
            if path == "/approve/suggested":
                groups = conn.execute(
                    """SELECT t.description_norm AS key, c.name AS cat FROM transactions t JOIN categories c ON c.id = t.category_id
                       JOIN batches b ON b.id = t.batch_id
                       WHERE t.category_status = 'proposed' AND b.status != 'committed' AND c.name != 'Uncategorised'
                       GROUP BY t.description_norm, c.name""").fetchall()
                done = 0
                for g in groups:
                    ids = [r[0] for r in conn.execute(
                        """SELECT t.id FROM transactions t JOIN batches b ON b.id = t.batch_id JOIN categories c ON c.id = t.category_id
                           WHERE t.category_status = 'proposed' AND t.description_norm = ? AND c.name = ? AND b.status != 'committed'""", (g["key"], g["cat"]))]
                    if ids:
                        done += categorize.approve(conn, ids, g["cat"], learn=False, actor=who)
                left = conn.execute("SELECT COUNT(DISTINCT description_norm) FROM transactions t JOIN batches b ON b.id = t.batch_id "
                                    "WHERE t.category_status = 'proposed' AND b.status != 'committed'").fetchone()[0]
                return self._redirect("/review", f"{done} line(s) approved as suggested. {left} merchant(s) still need a category from you.")
            if path == "/approve":
                ids = [r[0] for r in conn.execute(
                    """SELECT t.id FROM transactions t JOIN batches b ON b.id = t.batch_id
                       WHERE t.category_status = 'proposed' AND t.description_norm = ? AND b.status != 'committed'""", (form["key"],))]
                near = [r[0] for r in conn.execute(f"SELECT DISTINCT description FROM transactions WHERE id IN ({','.join('?' * len(ids))})", ids)] if ids else []
                n = categorize.approve(conn, ids, form["category"], learn=form.get("learn") == "1", actor=who)
                auto = self._auto_pass(conn, near)
                return self._redirect("/review", f"{n} line(s) set to {form['category']}" + (" and remembered" if form.get("learn") == "1" else "")
                                      + (f". {auto} more approved by themselves" if auto else ""))
            m = path.split("/")
            if len(m) == 4 and m[1] == "item" and m[3] == "comment":
                item_id = int(m[2])
                dx.add_comment(conn, item_id, who, form.get("body", ""))
                if form.get("status"):
                    dx.set_status(conn, item_id, form["status"], who, form.get("follow_up") or None)
                conn.commit()
                return self._redirect(f"/item/{item_id}", "Comment saved")
            if path == "/import":
                rep = importer.import_inbox(self.home, conn, date.fromisoformat(self._today()))
                if not rep.files:
                    return self._redirect("/upload", "The inbox is empty.", err=True)
                bad = [f for f in rep.files if f.status == "unrecognised"]
                dup = [f for f in rep.files if f.status == "duplicate"]
                msg = f"{len(rep.imported)} file(s) imported"
                if dup:
                    msg += f"; {len(dup)} had already been imported, so nothing was added twice"
                if bad:
                    msg += f"; {len(bad)} not recognised ({', '.join(f.name for f in bad[:3])})"
                return self._redirect("/upload", msg, err=bool(bad))
            if len(m) == 4 and m[1] == "imports" and m[3] == "submit":
                try:
                    commits.submit(conn, self.home, int(m[2]), who, form.get("ack") == "1", self._today())
                except commits.NeedsAcknowledgement as exc:
                    return self._redirect("/imports", f"{len(exc.issues)} thing(s) are still open. Tick the box to submit anyway.", err=True)
                sync = sheetsync.sync_if_linked(conn, self._today())
                bad = bool(sync) and sync.startswith("Google Sheet NOT")
                return self._redirect("/imports", f"Import #{m[2]} submitted." + (f" {sync}." if sync else ""), err=bad)
            if len(m) == 4 and m[1] == "imports" and m[3] == "reopen":
                commits.reopen(conn, int(m[2]), form.get("reason", ""), who)
                return self._redirect("/imports", f"Import #{m[2]} reopened.")
            if path == "/balances":
                saved = 0
                for key, value in form.items():
                    if key.startswith("bal_") and value.strip():
                        amount = float(value.replace(",", "").replace("₪", "").replace("$", "").strip())
                        balances.set_balance_for(conn, int(key[4:]), amount, form.get("as_of") or self._today())
                        saved += 1
                as_of = form.get("as_of") or self._today()
                kept = 0
                for p_ in balances.pending(conn, as_of):
                    key = f"bal_{p_['account']['id']}"
                    if form.get(key, "").strip() or not p_["latest"]:
                        continue
                    if form.get(f"same_{p_['account']['id']}") == "1" or (form.get("same_all") == "1" and not p_["folded"] and not p_["current"]):
                        balances.set_balance_for(conn, p_["account"]["id"], p_["latest"]["amount"], as_of)
                        kept += 1
                return self._redirect("/balances", f"{saved} balance(s) saved" + (f", {kept} kept as they were" if kept else ""))
            sheet_back = form.get("back") if form.get("back") in ("/upload", "/sheet") else "/sheet"
            if path == "/sheet/link":
                sheetsync.link(conn, form.get("url", ""))
                res = sheetsync.push(conn, self._today())
                return self._redirect(sheet_back, ("Linked. " if res["ok"] else "Saved, but the first update failed: ") + res["detail"], err=not res["ok"])
            if path == "/sheet/sync":
                res = sheetsync.push(conn, self._today())
                return self._redirect(sheet_back, ("Updated: " if res["ok"] else "Not updated: ") + res["detail"], err=not res["ok"])
            if path == "/sheet/notes":
                sheetsync.set_notes(conn, form.get("notes") == "1")
                return self._redirect(sheet_back, "Saved")
            if path == "/sheet/unlink":
                sheetsync.unlink(conn)
                return self._redirect(sheet_back, "Unlinked")
            if path == "/seed/dismiss":
                firstrun.dismiss_notice(conn)
                return self._redirect("/", "")
            if path == "/quit" and self.server:
                return self._redirect("/", "This is the always-on server, so it does not close from here.", err=True)
            if path == "/quit":
                self.push_phone_now()                     # leave the phone page up to date before closing
                if self.shutdown:
                    threading.Timer(0.5, self.shutdown).start()
                return _html(200, "<!doctype html><meta charset=utf-8><title>Closed</title><body style='font:16px system-ui;max-width:420px;margin:80px auto'>"
                                  "<h2>Finance Tracker has closed.</h2><p>You can close this window. Open the app again whenever you like.</p>")
            if path == "/history/save":
                token = form.get("t", "")
                src = self.home.data / "tmp" / f"history-{token}.xlsx"
                if not TOKEN_RE.match(token) or not src.exists():
                    return self._redirect("/history", "That preview has expired. Choose the file again.", err=True)
                extra = {form[f"src_{i}"]: form[f"dst_{i}"] for i in range(int(form.get("n_maps") or 0))
                         if form.get(f"dst_{i}")}
                res = sheet_import.save(conn, sheet_import.parse_workbook(src), form.get("primary") or "Ely", form.get("partner") or "Shir", extra)
                src.unlink(missing_ok=True)
                if res["batch_id"] is None:
                    return self._redirect("/imports", "Nothing new: this history was already imported.")
                return self._redirect("/imports", f"Old history saved as draft #{res['batch_id']}: {res['transactions']} lines, "
                                                  f"{res['balances']} balances, {res['rules_learned']} rules learned. Review it, then submit.")
            if path == "/setup/starter":
                found = starter.find(self.app_dir)
                if not found:
                    return self._redirect("/setup", "No starter setup file was found.", err=True)
                done = starter.apply(conn, found)
                return self._redirect("/setup", f"Starter setup applied: {done['owners']} people, {done['accounts']} accounts, {done['rules']} rules.")
            if path == "/setup/owner":
                accounts_mod.add_owner(conn, form["name"].strip())
                return self._redirect("/setup", f"{form['name'].strip()} added")
            if path == "/setup/alias":
                accounts_mod.add_alias(conn, form["owner"], form.get("alias", ""))
                return self._redirect("/setup", "Name saved")
            if path == "/setup/alias/remove":
                accounts_mod.remove_alias(conn, int(form["id"]))
                return self._redirect("/setup", "Name removed")
            if path == "/setup/account-owner":
                accounts_mod.set_owner_by_id(conn, int(form["id"]), form.get("owner") or None)
                return self._redirect("/setup", "Saved")
            if path == "/setup/rule":
                dest = None
                if form.get("destination"):
                    dest = conn.execute("SELECT label FROM accounts WHERE id = ?", (int(form["destination"]),)).fetchone()[0]
                categorize.add_rule_from_form(conn, form["pattern"], form.get("category", ""), form.get("mode", "spend"), dest)
                return self._redirect("/setup", "Rule saved")
            if path == "/setup/category/merge":
                res = categorize.merge_category(conn, form["src"], form["dst"])
                return self._redirect("/setup", f"“{form['src']}” merged into “{form['dst']}”: {res['lines']} lines moved")
            if path == "/setup/category/treatment":
                changed = 0
                for key, val in form.items():
                    if key.startswith("t_") and key[2:].isdigit():
                        changed += 1 if categorize.set_treatment(conn, int(key[2:]), val) else 0
                conn.commit()
                return self._redirect("/setup", f"{changed} categor{'y' if changed == 1 else 'ies'} changed. Your totals now follow." if changed else "Nothing changed.")
            if path == "/regular/add":
                raw = (form.get("amount") or "").replace(",", "").strip()
                try:
                    amount = float(raw) if raw else None
                    tol = float((form.get("tolerance") or "8").replace(",", "")) / 100
                except ValueError:
                    raise ValueError("The amount and the allowed difference must be numbers.")
                regulars.add(conn, form.get("name", ""), form.get("pattern", ""), form.get("direction", ""), amount, tol)
                conn.commit()
                return self._redirect("/recurring#expected", f"Now tracking “{form.get('name', '').strip()}”.")
            if path == "/regular/remove":
                regulars.remove(conn, int(form.get("id", 0)))
                conn.commit()
                return self._redirect("/recurring#expected", "Stopped tracking it.")
            if path == "/setup/split/add":
                splits.add_rule(conn, form.get("pattern", ""), float(form.get("amount", "0").replace(",", "") or 0), form.get("fixed_cat", ""), form.get("rest_cat", ""))
                done = splits.apply_to_all(conn)
                conn.commit()
                return self._redirect("/setup", f"Rule saved. {done['split']} payment(s) split into two parts" + (f", {done['whole']} counted whole" if done["whole"] else "") + ".")
            if path == "/setup/split/delete":
                splits.delete_rule(conn, int(form.get("id", 0)))
                conn.commit()
                return self._redirect("/setup", "Rule deleted. Payments already split stay split; undo one from the Transactions page.")
            if path == "/setup/category/new":
                categorize.add_category(conn, form.get("name", ""), form.get("treatment", "spending"))
                conn.commit()
                return self._redirect("/setup", f"Category “{form.get('name', '').strip()}” added.")
            if path == "/line/split":
                back = form.get("back", "/")
                if not back.startswith("/") or back.startswith("//") or "\n" in back or "://" in back:
                    back = "/"
                splits.split_line(conn, int(form["id"]), float((form.get("first") or "0").replace(",", "") or 0), form.get("cat1", ""), form.get("cat2", ""), who)
                conn.commit()
                return self._redirect(back, "Split into two parts.")
            if path == "/line/unsplit":
                back = form.get("back", "/")
                if not back.startswith("/") or back.startswith("//") or "\n" in back or "://" in back:
                    back = "/"
                ok = splits.unsplit(conn, int(form["id"]), who)
                conn.commit()
                return self._redirect(back, "Back to one payment, waiting for a category." if ok else "That payment is not split.", err=not ok)
            if path == "/setup/category/rename":
                categorize.rename_category(conn, form["old"], form.get("new", ""))
                return self._redirect("/setup", f"Renamed to “{form['new'].strip()}”")
            if path == "/setup/rule/toggle":
                categorize.toggle_rule(conn, int(form["id"]))
                return self._redirect("/setup", "Saved")
            if path == "/setup/rule/delete":
                categorize.delete_rule(conn, int(form["id"]))
                return self._redirect("/setup", "Rule deleted")
            if path == "/setup/shortcut":
                exe = Path(sys.executable).with_name("pythonw.exe")
                target = str(exe if exe.exists() else sys.executable)
                lnk = appmode.create_desktop_shortcut(target, "-m ftracker app", str(self.app_dir))
                return self._redirect("/setup", f"Icon added to your desktop ({Path(lnk).name})")
            if path == "/fx/set":
                fx.set_rate(conn, self._today(), "USD", "ILS", float(form["rate"].replace(",", "")), "manual")
                conn.commit()
                return self._redirect("/balances", f"Dollar rate set to {form['rate']}")
            if path == "/phone/cloud/on":
                phone_cloud.turn_on(conn)
                res = sheetsync.push(conn, self._today()) if sheetsync.status(conn)["linked"] else {"ok": False, "detail": "The Google Sheet is not linked yet."}
                return self._redirect("/setup", ("Phone page is on and the first numbers were sent." if res["ok"] else "Turned on, but sending failed: " + res["detail"]), err=not res["ok"])
            if path == "/phone/cloud/send":
                res = sheetsync.push(conn, self._today())
                if res["ok"]:
                    sheetsync._set_setting(conn, "cloud_hash", phone_cloud._digest(phone_cloud.payload_extras(conn, self._today())))
                    conn.commit()
                return self._redirect("/setup", "Sent to your phone page." if res["ok"] else "Not sent: " + res["detail"], err=not res["ok"])
            if path == "/phone/cloud/off":
                phone_cloud.turn_off(conn)
                return self._redirect("/setup", "The phone page is turned off. It still holds the last numbers until you delete the Sheet's hidden _phone tab.")
            if path == "/phone/on":
                pin = f"{secrets.randbelow(10 ** 6):06d}"
                conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('phone_access', '1')")
                conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('phone_pin', ?)", (pin,))
                conn.commit()
                return self._redirect("/setup", "Phone access is set. Close the app with Quit and open it again to start it.")
            if path == "/phone/off":
                conn.execute("DELETE FROM settings WHERE key IN ('phone_access', 'phone_pin')")
                conn.commit()
                return self._redirect("/setup", "Phone access is off. Close the app with Quit and open it again.")
            if path == "/accounts/arrange":
                ids = [int(x) for x in form.get("order", "").split(",") if x.isdigit()]
                balances.set_arrangement(conn, ids, int(form.get("above", "0") or 0))
                return Response(200, b"ok", [("Content-Type", "text/plain")])
            if path in ("/accounts/move", "/accounts/rename", "/accounts/close", "/accounts/delete"):
                try:
                    aid = int(form["id"])
                    if path == "/accounts/move":
                        accounts_mod.move_account(conn, aid, "up" if form.get("dir") == "up" else "down")
                        return self._redirect("/balances", "")
                    if path == "/accounts/rename":
                        accounts_mod.rename_account(conn, aid, form.get("label", ""))
                        return self._redirect("/balances", "Renamed")
                    if path == "/accounts/close":
                        date.fromisoformat(form.get("on", ""))
                        accounts_mod.close_account(conn, aid, form["on"])
                        return self._redirect("/balances", "Closed. It stays in your history before that date.")
                    accounts_mod.delete_account(conn, aid)
                    return self._redirect("/balances", "Deleted")
                except (ValueError, KeyError) as exc:
                    return self._redirect("/balances", str(exc), err=True)
            if path == "/setup/card-payer":
                try:
                    accounts_mod.set_card_payer(conn, int(form["card"]), form.get("payer", ""))
                except (ValueError, KeyError) as exc:
                    return self._redirect("/setup", str(exc), err=True)
                return self._redirect("/setup", "Saved")
            if path == "/watch/set":
                try:
                    chosen = watchfolder.set_folder(conn, self.home, form.get("folder", ""))
                except ValueError as exc:
                    return self._redirect("/setup", str(exc), err=True)
                note = watchfolder.scan(conn, self.home, date.fromisoformat(self._today()), force=True)
                return self._redirect("/upload", f"Watching {chosen}. " + (note or "Nothing new to import yet."))
            if path == "/watch/downloads":
                folder = watchfolder.downloads_folder()
                if folder is None:
                    return self._redirect("/upload", "Your Downloads folder was not found. Paste a folder path below instead.", err=True)
                watchfolder.set_folder(conn, self.home, str(folder))
                return self._redirect("/upload", f"Watching {folder}: statements you download there are imported by themselves.")
            if path == "/watch/check":
                if self.server:
                    ok, err = driveserver.pull(conn, self.home)
                    if not ok:
                        return self._redirect("/upload", "Could not read your Drive folder: " + err, err=True)
                note = watchfolder.scan(conn, self.home, date.fromisoformat(self._today()), force=True)
                return self._redirect("/upload", note or "Nothing new in the folder.")
            if path == "/screens/language":
                if not hasattr(os, "startfile"):
                    return self._redirect(back, "This only works on Windows.", err=True)
                try:
                    os.startfile("ms-settings:regionlanguage")              # a fixed Windows Settings page, nothing from the form
                except OSError as exc:
                    return self._redirect(back, f"Windows would not open the settings page ({exc}). Open Settings, Time & language, Language & region yourself.", err=True)
                return self._redirect(back, "Windows Settings opened. Add Hebrew there, then Quit this app and open it again.")
            if path == "/screens/install":
                ok, log = ocr.install()
                return self._redirect("/screens", "Text recognition is on." if ok else "It could not be installed: " + log[-160:], err=not ok)
            if path == "/screens/skip":
                name = screens.safe_name(form.get("image", ""))
                f = screens.dir_of(self.home) / (name or "")
                if name and f.is_file():
                    screens.mark_done(conn, f)
                return self._redirect("/", "Left as it is.")
            if path == "/screens/approve":
                name = screens.safe_name(form.get("image", ""))
                f = screens.dir_of(self.home) / (name or "")
                rows = []
                try:
                    for i in range(int(form.get("n", "0"))):
                        if form.get(f"r{i}_on") == "1" and form.get(f"r{i}_account", "").isdigit():
                            rows.append({"account_id": int(form[f"r{i}_account"]), "amount": float(form[f"r{i}_amount"].replace(",", "").replace("₪", "").replace("$", "").strip()),
                                         "currency": form.get(f"r{i}_cur", "ILS"), "label": form.get(f"r{i}_label", ""), "section": form.get(f"r{i}_section", "")})
                    for key, value in form.items():
                        if key.startswith("m_") and key[2:].isdigit() and value.strip():
                            rows.append({"account_id": int(key[2:]), "amount": float(value.replace(",", "").replace("₪", "").replace("$", "").strip())})
                except ValueError:
                    return self._redirect("/screen/" + quote(name or ""), "One of the amounts is not a number. Check the boxes.", err=True)
                if not rows:
                    return self._redirect("/screen/" + quote(name or ""), "Nothing is ticked and no balance was typed.", err=True)
                n = screens.approve(conn, rows, form.get("as_of") or self._today())
                if name and f.is_file():
                    screens.mark_done(conn, f)
                return self._redirect("/", f"{n} balance(s) saved from the screenshot")
            if path == "/screens/charges/approve":
                name = screens.safe_name(form.get("image", ""))
                f = screens.dir_of(self.home) / (name or "")
                back = "/screen/" + quote(name or "") + "?as=charges"
                if not name or not f.is_file():
                    return self._redirect("/upload", "That picture is not waiting any more.", err=True)
                try:
                    last4 = form.get("last4", "").strip()
                    if not (last4.isdigit() and len(last4) == 4):
                        raise ValueError("Type the last 4 digits of the card.")
                    if form.get("issuer") not in ("isracard", "amex", "cal", "max"):
                        raise ValueError("Pick the card company.")
                    billing = date.fromisoformat(form.get("billing", ""))
                    stated = float(form["stated"].replace(",", "").replace("₪", "").strip()) if form.get("stated", "").strip() else None
                    lines = []
                    for i in range(int(form.get("n", "0"))):
                        if form.get(f"r{i}_on") != "1" or not (form.get(f"r{i}_name", "").strip() or form.get(f"r{i}_amount", "").strip()):
                            continue
                        raw = form.get(f"r{i}_amount", "").replace(",", "").replace("₪", "").replace("\u200e", "").strip()
                        if raw.startswith("(") and raw.endswith(")"):
                            raw = "-" + raw[1:-1]
                        lines.append({"date": date.fromisoformat(form.get(f"r{i}_date", "")), "description": form.get(f"r{i}_name", ""),
                                      "amount": float(raw), "note": form.get(f"r{i}_note", "")})
                    if not any(ln["amount"] for ln in lines):
                        raise ValueError("Nothing is ticked, or every amount is zero.")
                except (ValueError, KeyError):
                    return self._redirect(back, "Every ticked line needs a date and an amount, and the card, its last 4 digits and the billing date must be filled in.", err=True)
                acct = screens_txns.find_account(conn, last4)
                parsed = screens_txns.to_parsed(acct["issuer"] if acct and acct["issuer"] != "manual" else form["issuer"], last4,
                                                acct["label"] if acct else "", billing, stated, lines)
                res = importer.import_parsed(self.home, conn, parsed, f, date.fromisoformat(self._today()))
                if res.status == "duplicate":
                    screens.mark_done(conn, f)
                    return self._redirect("/upload", "That picture was already imported, so nothing was added twice.", err=True)
                screens.mark_done(conn, f)
                msg = (f"{res.new_txns} charge(s) saved for the card ending {last4}, billed {billing:%d/%m/%Y}"
                       + (f"; {res.skipped_txns} were already here from a statement" if res.skipped_txns else "") + ".")
                return self._redirect("/review" if res.new_txns else "/upload", msg)
            if path == "/setting/card-basis":
                n = booking.set_basis(conn, form.get("basis", ""))
                return self._redirect(form.get("next") if form.get("next") in ("/", "/setup") else "/setup",
                                      f"Card purchases now count in the month {'you bought them' if form['basis'] == 'purchase' else 'the card is billed'}. {n} payment(s) moved.")
            if path == "/alerts/dismiss":
                alerts.dismiss(conn, form.get("id", ""))
                return self._redirect("/alerts", "Dismissed")
            if path == "/trips/new":
                try:
                    tid = trips.create(conn, form.get("name", ""), form.get("kind", "tag"), form.get("start") or None, form.get("end") or None)
                except ValueError as exc:
                    return self._redirect("/trips", str(exc), err=True)
                return self._redirect(f"/trip/{tid}", "Added")
            if path == "/trip/delete":
                trips.delete(conn, int(form.get("tag", 0)))
                return self._redirect("/trips", "Deleted")
            if path == "/trip/add":
                n = trips.attach(conn, int(form["tag"]), [int(x) for x in multi.get("line", []) if x.isdigit()])
                return self._redirect(f"/trip/{form['tag']}", f"{n} payment(s) added")
            if path == "/trip/remove":
                trips.detach(conn, int(form["tag"]), int(form["id"]))
                return self._redirect(f"/trip/{form['tag']}", "Taken out")
            if path == "/tag/add-line":
                if form.get("tag", "").isdigit() and form.get("id", "").isdigit():
                    trips.attach(conn, int(form["tag"]), [int(form["id"])])
                    back = form.get("back", "/")
                    back = back if back.startswith("/") and not back.startswith("//") and "://" not in back and "\n" not in back else "/"
                    return self._redirect(back, "Added to the trip")
                return self._redirect("/", "Choose a trip or tag first.", err=True)
            if path == "/cash/add":
                back = form.get("back", "/cash")
                back = back if back.startswith("/") and not back.startswith("//") and "://" not in back and "\n" not in back else "/cash"
                try:
                    cash.add(conn, form.get("when", ""), float((form.get("amount") or "0").replace(",", "")), form.get("description", ""),
                             form.get("category", ""), [int(form["tag"])] if form.get("tag", "").isdigit() else [])
                except ValueError as exc:
                    return self._redirect(back, str(exc), err=True)
                return self._redirect(back, "Payment added")
            if path == "/cash/delete":
                cash.delete(conn, int(form.get("id", 0)))
                return self._redirect("/cash", "Deleted")
            if path == "/budgets/save":
                amounts: dict[str, float] = {}
                for cat, amt in zip(multi.get("cat", []), multi.get("amt", [])):
                    amt = amt.replace(",", "").replace("₪", "").strip()
                    if not amt:
                        continue
                    try:
                        amounts[cat] = float(amt)
                    except ValueError:
                        return self._redirect("/budgets", f"“{amt}” is not a number.", err=True)
                n = budgets.save(conn, amounts)
                return self._redirect("/", f"{n} budget(s) saved")
            if path == "/budgets/fill":
                months = summary.months_available(conn)
                done = [m for m in months if m < self._today()[:7]]
                usual = budgets.usual(conn, (done or months)[-6:])
                n = budgets.save(conn, {c: -(-v // 50) * 50 for c, v in usual.items() if c != "Uncategorised" and v >= 50})
                return self._redirect("/budgets", f"Filled in {n} budget(s) from your usual spending. Change any of them and save.")
            if path == "/backup/set":
                try:
                    chosen = cloudbackup.set_folder(conn, self.home, form.get("folder", ""))
                except ValueError as exc:
                    return self._redirect("/setup", str(exc), err=True)
                note = cloudbackup.run(conn, self.home, "first")
                return self._redirect("/setup", note or f"Backing up to {chosen}", err="try again" in note)
            if path == "/backup/now":
                note = cloudbackup.run(conn, self.home, "manual")
                return self._redirect("/setup", note or "Choose a backup folder first.", err=not note or "try again" in note)
            if path == "/backup/clear":
                cloudbackup.clear(conn)
                return self._redirect("/setup", "No longer backing up to a folder.")
            if path == "/backup/restore":
                if form.get("sure") != "1" or "|" not in form.get("pick", ""):
                    return self._redirect("/setup", "Tick the box to confirm, then choose a backup.", err=True)
                where, name = form["pick"].split("|", 1)
                try:
                    msg = cloudbackup.restore(conn, self.home, where, name)
                except (ValueError, sqlite3.Error, OSError) as exc:
                    return self._redirect("/setup", f"Could not restore: {exc}", err=True)
                return self._redirect("/", msg)
            if path == "/watch/clear":
                watchfolder.clear(conn)
                return self._redirect("/setup", "No longer watching a folder.")
            if path == "/wealth/include":
                shown = [int(x) for x in multi.get("shown", []) if x.isdigit()]
                balances.set_in_wealth(conn, shown, {a for a in shown if form.get(f"inc_{a}") == "1"})
                return self._redirect("/wealth", "Saved. Net worth now counts only the accounts you ticked.")
            if path in ("/line/category", "/line/leaveout", "/line/split", "/line/unsplit") and form.get("id", "").isdigit() and not form.get("ok_closed"):
                row = conn.execute("SELECT budget_month FROM transactions WHERE id = ?", (int(form["id"]),)).fetchone()
                if row and closing.is_closed(conn, row[0]):
                    return self._redirect("/", f"{row[0]} is closed. Reopen it first, or tick “this month is closed” on the payment.", err=True)
            if path == "/line/category":
                back = form.get("back", "/")
                if not back.startswith("/") or back.startswith("//") or "\n" in back or "://" in back:
                    back = "/"
                try:
                    categorize.approve(conn, [int(form["id"])], form["category"], learn=form.get("learn") == "1", actor=who)
                except (ValueError, KeyError, PermissionError) as exc:
                    return self._redirect(back, str(exc), err=True)
                return self._redirect(back, f"Moved to {form['category']}")
            if path == "/setting/reimbursed":
                summary.set_include_reimbursed(conn, form.get("on") == "1")
                return self._redirect(form.get("next") if form.get("next") in ("/", "/spending") else "/", "Vituri is now " + ("counted in" if form.get("on") == "1" else "left out of") + " spending")
            if path == "/close/do":
                m = form.get("m", "")
                if len(m) != 7:
                    return self._redirect("/", "Pick a month.", err=True)
                closing.set_closed(conn, m, form.get("reopen") != "1")
                return self._redirect("/" if form.get("reopen") != "1" else f"/close?m={m}",
                                      f"{m} is closed" if form.get("reopen") != "1" else f"{m} is open again")
            if path == "/line/leaveout":
                back = form.get("back", "/")
                if not back.startswith("/") or back.startswith("//") or "\n" in back or "://" in back:
                    back = "/"
                try:
                    summary.set_left_out(conn, int(form["id"]), form.get("on") == "1")
                except (ValueError, KeyError):
                    return self._redirect(back, "Pick a payment.", err=True)
                return self._redirect(back, "Left out of the totals" if form.get("on") == "1" else "Counted again")
            if path == "/fx/refresh":
                res = fx.refresh_current(conn, self._today(), force=True, replace_typed=True)
                if res["status"] == "failed":
                    return self._redirect("/balances", "Could not reach a rate source (offline?). Type today's rate instead.", err=True)
                return self._redirect("/balances", f"Dollar rate: ₪{res['rate']:.3f} ({res['source']}, {res['date']})")
            if path == "/accounts":
                accounts_mod.add_account(conn, form["kind"], "manual", form["label"].strip(), form.get("owner") or None, form.get("currency", "ILS"))
                return self._redirect("/balances", "Account added")
            if path == "/goals":
                def number(key, label, whole=False):
                    raw = (form.get(key) or "").replace(",", "").strip()
                    if not raw:
                        return None
                    try:
                        return int(raw) if whole else float(raw)
                    except ValueError:
                        raise ValueError(f"{label} must be a number, for example {'45' if whole else '500000'}.")
                amount = number("amount", "The target amount")
                if amount is None:
                    raise ValueError("Type the target amount.")
                goals.add_goal(conn, form["name"].strip(), amount, form.get("currency", "ILS"),
                               form.get("by") or None, number("age", "The age", True), form.get("owner") or None,
                               [int(a) for a in multi.get("account", [])], (number("return", "The yearly return") or 0.0) / 100)
                return self._redirect("/wealth" if form.get("back") == "/wealth" else "/goals", "Goal added")
            if path == "/goals/remove":
                conn.execute("UPDATE goals SET active = 0 WHERE id = ?", (int(form.get("id", 0)),))
                conn.commit()
                return self._redirect("/wealth", "Goal removed")
            if path == "/birth":
                goals.set_birth_date(conn, form["owner"], form["birth"])
                return self._redirect("/goals", "Birth date saved")
        except (ValueError, PermissionError, LookupError, KeyError) as exc:
            conn.rollback()
            if isinstance(exc, PermissionError) and exc.args and isinstance(exc.args[0], int):      # the operating system refused (error 13), not one of our messages
                errorlog.record(self.home, f"{path}", exc)
                return self._redirect(back, errorlog.describe(exc), err=True)
            return self._redirect(back, str(exc.args[0]) if exc.args else "That did not work.", err=True)
        except Exception as exc:                          # anything unexpected: say what it was, keep the details, stay on the page you were on
            conn.rollback()
            errorlog.record(self.home, f"{path}", exc)
            return self._redirect(back, errorlog.describe(exc) + " (details are in error-log.txt in your data folder)", err=True)
        return _html(404, "<h1>Not found</h1>")


def serve(home: Home, port: int = 8765, lan: bool = False, pin: str | None = None, open_browser: bool = True,
          app_mode: bool = False, server: bool = False, allow_hosts: tuple = (), drive_in: str | None = None, drive_out: str | None = None) -> None:
    try:
        _serve(home, port, lan, pin, open_browser, app_mode, server, allow_hosts, drive_in, drive_out)
    except Exception:
        import traceback
        print(traceback.format_exc())            # in app mode this lands in app-log.txt
        if sys.stdout is not sys.__stdout__ and sys.__stderr__:
            traceback.print_exc(file=sys.__stderr__)
        raise


def _serve(home: Home, port: int, lan: bool, pin: str | None, open_browser: bool, app_mode: bool, server: bool = False, allow_hosts: tuple = (),
           drive_in: str | None = None, drive_out: str | None = None) -> None:
    home.ensure()
    log = None
    if app_mode:
        # Started without a console (pythonw): print would crash, so send output to a log file you can send me.
        log = open(home.root / "app-log.txt", "a", encoding="utf-8", buffering=1)
        sys.stdout = sys.stderr = log
        port = appmode.PREFERRED_PORT
        if not appmode._free(port):
            if appmode.is_ours(port):                      # already running: just bring up a window
                appmode.open_window(f"http://localhost:{port}/")
                return
            port = appmode.pick_port(port + 1)
    moved = migrate_legacy(home)
    if moved:
        print(moved)
    conn = connect(home.db_path)
    try:
        need_load = firstrun.needed(conn, appmode.app_dir()) or not firstrun.repair_done(conn) or bool(datafixes.pending(conn, appmode.app_dir()))
        try:
            booking.repair_continued_charges(conn)           # instalments without a marker count in the month they are billed
            categorize.repair_transfer_kinds(conn)           # lines you filed under savings or transfers are treated as transfers
        except sqlite3.Error:
            pass
        phone_on = conn.execute("SELECT value FROM settings WHERE key = 'phone_access'").fetchone()
        phone_pin = (conn.execute("SELECT value FROM settings WHERE key = 'phone_pin'").fetchone() or [None])[0] if phone_on else None
    finally:
        conn.close()
    if lan and not pin:
        pin = f"{secrets.randbelow(10 ** 6):06d}"
    watchdog = appmode.Watchdog(time.time()) if app_mode else None
    if server:
        phone_pin, lan, pin, open_browser = None, False, None, False
        c0 = connect(home.db_path)
        try:
            if not servermode.users(c0):
                print("No one can sign in yet. Add a person first:  python -m ftracker user add Ely")
            if drive_in or drive_out:
                driveserver.configure(c0, home, drive_in, drive_out)
            has_drive = bool(driveserver._get(c0, driveserver.IN_KEY) or driveserver._get(c0, driveserver.OUT_KEY))
        finally:
            c0.close()
        if has_drive:
            if not driveserver.available():
                print("rclone is not installed, so Google Drive is not being read. See SERVER-SETUP.txt.")
            else:
                driveserver.start_background(home, connect)
    app = App(home, pin if not phone_pin else None, lan or bool(phone_pin), watchdog=watchdog, phone_pin=phone_pin, port=port,
              server=server, allow_hosts=allow_hosts)
    app.loading = need_load

    def load_starting_data():
        c = connect(home.db_path)
        try:
            if firstrun.needed(c, appmode.app_dir()):
                firstrun.run(c, home, appmode.app_dir())
            firstrun.repair(c, appmode.app_dir(), home)
            datafixes.apply(c, home, appmode.app_dir())
        except Exception:
            import traceback
            print(traceback.format_exc())
        finally:
            c.close()
            app.loading = False
    if need_load:             # the window opens at once and shows a loading page, instead of nothing for a minute
        threading.Thread(target=load_starting_data, daemon=True).start()

    class Handler(BaseHTTPRequestHandler):
        def _send(self, res: Response):
            self.send_response(res.status)
            for k, v in res.headers:
                self.send_header(k, v)
            self.send_header("Content-Security-Policy", CSP)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(res.body)))
            self.end_headers()
            self.wfile.write(res.body)

        def _headers(self):
            h = dict(self.headers)
            h["X-Client-IP"] = self.client_address[0]            # set here, never taken from the request
            return h

        def do_GET(self):
            self._send(app.handle("GET", self.path, self._headers()))

        def do_POST(self):
            n = int(self.headers.get("Content-Length") or 0)
            limit = uploads.MAX_BYTES + 1_000_000 if self.path in UPLOAD_PATHS else 1_000_000
            self._send(app.handle("POST", self.path, self._headers(), self.rfile.read(min(n, limit))))

        def log_message(self, *a):
            pass

    httpd = ThreadingHTTPServer(("0.0.0.0" if (lan or phone_pin) else "127.0.0.1", port), Handler)
    app.shutdown = httpd.shutdown
    url = f"http://localhost:{port}/"
    if watchdog:
        def watch():
            while True:
                time.sleep(5)
                if watchdog.should_stop(time.time(), app.active):
                    app.push_phone_now()
                    httpd.shutdown()
                    return
        threading.Thread(target=watch, daemon=True).start()
    if app_mode or sys.stdout:
        print(f"Dashboard running at {url}" + ("" if app_mode else "   (Ctrl+C to stop)"))
    if lan:
        print(f"Open on your home network at http://<this computer's address>:{port}/ with PIN {pin}\n"
              "This is plain HTTP on your own network; only use it at home.")
    if open_browser:
        if app_mode:
            threading.Thread(target=appmode.open_window, args=(url,), daemon=True).start()
        else:
            webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        if log:
            log.flush()
