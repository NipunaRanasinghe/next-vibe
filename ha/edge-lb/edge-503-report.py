#!/usr/bin/env python3
"""Report user-facing edge 5xx answers to the app's error log.

A 503 written by Caddy itself (drained peer, replay to a closed origin,
admission refusal) never reaches an application process, so before this
report it showed up nowhere but in `docker logs` of the edge. Each run reads
the edge's failure log since the previous run, groups the user requests by
edge, phase and cause, and posts one error per group to this box's app
(`client-log`, occurrences = request count). Probes and the peer's scheduled
admission checks are left out.

Runs on the host as root from ha-edge-503-report.timer (every minute).
Stdlib only. Never prints request data: the failure log already drops
headers, URIs and user ids.

Config: /etc/ha-failover/ha.env (HA_NODE, HA_SELF_WG), overridable via env:
  HA_CADDY_CONTAINER   edge container (s1: caddy-caddy-1, s2: caddy)
  HA_APP_LOCAL_URL     this box's app (s1: http://127.0.0.1:3000,
                       s2: http://$HA_SELF_WG:3100)
  HA_CADDY_DRAIN_DIR   Caddy drain flags (as scripts/ha-node-drain.sh)
  HA_ZONE_DIR          DNS drain files (default /srv/ha-edge/zones)
  HA_EDGE_REPORT_STATE state file (default /var/lib/ha-edge-503-report/state.json)
  HA_EDGE_LOG_ARCHIVE  directory for the persisted failure log (default
                       /var/log/ha-edge; one JSON-lines file per UTC day,
                       kept ARCHIVE_DAYS days). `docker logs` of the edge is
                       lost whenever its container is recreated, so every
                       failure-log line read here is also appended to disk.

Usage: edge-503-report.py [--dry-run]   (--dry-run prints the reports only)
"""
import datetime
import http.client
import json
import os
import re
import socket
import sqlite3
import subprocess
import sys
import urllib.error
import urllib.request
from collections import Counter
from pathlib import Path

MESSAGE = "Edge answered 503 to user requests"
ADMISSION_MESSAGE = "Edge admission check failed"
FAILURE_LOGGER = "http.log.access.unbottled_failures"
# Readiness probes (DNS health, canaries, monitors) and the peer's scheduled
# admission checks are not user requests. `drained-peer-admission` is this
# drained edge refusing a request the peer edge relayed: the user's answer is
# the peer's, which replays a GET to its own origin (`edge_replay_closed`) and
# logs any 5xx it still returns in its own failure log. Counting the refusal
# here too reported a served request as a user 503 (2026-12-11 14:04, s2
# drained for the r1211f swap; s1 logged no failure for it).
NOT_USER_PHASES = {"readiness", "drained-peer-admission"}
NOT_USER_SURFACES = {"ha-admission-health"}
# 503s the app's own proxy chose and already counts as an operational outcome:
# the anonymous-render cap answers a burst with its auto-retrying page
# (`[Proxy] Anonymous page render over the network or node cap answered with
# retry`). Both edges log the marker header, also when they only relayed the
# page from the peer. Reporting them again made one shed burst (2026-12-11
# 09:37-09:52, 329 counted sheds) look like a 304-request edge outage.
APP_COUNTED_READINESS = {"v1-anonymous-render-capacity"}
MAX_PENDING = 200
FIRST_RUN_LOOKBACK = datetime.timedelta(minutes=2)
SAMPLE_IDS = 5
ARCHIVE_DAYS = 30
ARCHIVE_PREFIX = "edge-failures-"
READINESS_DETAIL = re.compile(
    r"(?:db-(?:not-writable-primary|payload-mismatch|(?:connect|query)-(?:[A-Z0-9_]{2,32}|failed|timeout))"
    r"|renderer-(?:(?:http-[1-5][0-9]{2}|deadline|closed-before-response|connection-refused|socket-error)"
    r"(?:-cpu-steal-(?:[3-9][0-9]|100)pct-[1-9][0-9]{0,8}ms)?|capacity-(?:network|total))"
    r"|sample-stale)"
)
LEAD_FAILURE = re.compile(
    r"(?:lookup|create|crawler-policy|geo|provision):"
    r"(?:pool-unavailable|before-checkout|checkout|lookup|begin|provision"
    r"|find-reusable-guest|insert-guest|link-guest-pool|commit|driver)"
)
WARMUP_ROUTES = {
    "/en-GLOBAL/threads/incognito/new": "incognito-chat",
    "/en-GLOBAL/help": "help",
    "/api/en-GLOBAL/vibe/agent/models/uncensored-consent": "uncensored-consent",
    "/api/en-GLOBAL/analytics/web-vitals": "web-vitals",
}


def readiness_detail(event):
    value = event.get("upstream_readiness_detail")
    return value if isinstance(value, str) and READINESS_DETAIL.fullmatch(value) else None


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    path = Path(os.environ.get("HA_NODE_ENV", "/etc/ha-failover/ha.env"))
    if path.is_file():
        for line in path.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                env[key.strip()] = value.strip().strip('"').strip("'")
    env.update({k: v for k, v in os.environ.items() if k.startswith("HA_")})
    return env


def settings(env: dict[str, str]) -> dict[str, str]:
    node = env.get("HA_NODE", "")
    if node not in ("s1", "s2"):
        sys.exit("HA_NODE must be s1 or s2")
    s1 = node == "s1"
    return {
        "node": node,
        "domain": env.get("HA_DOMAIN", ""),
        "peer": env.get("HA_PEER_PUBLIC", ""),
        "mailer": env.get("HA_MAIL_BIN", "/usr/local/sbin/ha-mail"),
        "caddy": env.get("HA_CADDY_CONTAINER") or ("caddy-caddy-1" if s1 else "caddy"),
        "app_url": env.get("HA_APP_LOCAL_URL")
        or ("http://127.0.0.1:3000" if s1 else f"http://{env.get('HA_SELF_WG', '127.0.0.1')}:3100"),
        "drain_dir": env.get("HA_CADDY_DRAIN_DIR")
        or ("/srv/caddy-primary/ha-drain" if s1 else "/srv/caddy-secondary/ha-drain"),
        "zone_dir": env.get("HA_ZONE_DIR", "/srv/ha-edge/zones"),
        "state": env.get("HA_EDGE_REPORT_STATE", "/var/lib/ha-edge-503-report/state.json"),
        "archive": env.get("HA_EDGE_LOG_ARCHIVE", "/var/log/ha-edge"),
    }


def iso(ts: float) -> str:
    return datetime.datetime.fromtimestamp(ts, datetime.UTC).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def drain_state(cfg: dict[str, str]) -> str:
    """Which nodes are drained right now (DNS files on this box + own Caddy flag)."""
    drained = set()
    zone = Path(cfg["zone_dir"])
    for node in ("s1", "s2"):
        if (zone / f"drain.{node}").exists():
            drained.add(node)
    if (Path(cfg["drain_dir"]) / cfg["node"]).exists():
        drained.add(cfg["node"])
    return ",".join(sorted(drained)) or "none"


def is_reportable_failure(event: dict) -> bool:
    return (
        event.get("logger") == FAILURE_LOGGER
        and event.get("status") in (502, 503, 504)
        and event.get("surface") not in NOT_USER_SURFACES
        and event.get("edge_phase") not in NOT_USER_PHASES
    )


def is_app_counted(event: dict) -> bool:
    return event.get("upstream_readiness") in APP_COUNTED_READINESS


def text(value: object) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    return "" if value is None else str(value)


def group_key(event: dict) -> tuple[str, ...]:
    # A peer's selection GET has no scheduled-health header. It can fail
    # before the original request is dispatched to either edge.
    surface = event.get("surface")
    if event.get("edge_phase") == "peer-relay" and event.get("edge_path") == "/_ha/admit":
        surface = "peer-admission"
    return (
        text(event.get("edge")),
        text(event.get("edge_phase")),
        text(event.get("status")),
        text(event.get("upstream_readiness")),
        text(event.get("edge_first_failure_status")),
        text(event.get("edge_replayed")),
        text(event.get("edge_replay_closed")),
        text(event.get("edge_error_status")),
        # This edge's own proxy error class, else the inner hop's (origin or
        # peer relay listener) from its X-HA-Error-Class answer.
        text(event.get("edge_error_class") or event.get("upstream_error_class")),
        text(surface),
        text(event.get("automation")),
    )


KEY_NAMES = (
    "edge", "edgePhase", "status", "upstreamReadiness", "edgeFirstFailureStatus",
    "edgeReplayed", "edgeReplayClosed", "edgeErrorStatus", "edgeErrorClass", "surface",
    "automation",
)


def archive(cfg: dict[str, str], lines: list[tuple[float, str]]) -> None:
    """Append failure-log lines to per-day files and drop files past ARCHIVE_DAYS."""
    directory = Path(cfg["archive"])
    directory.mkdir(parents=True, exist_ok=True)
    os.chmod(directory, 0o750)
    by_day: dict[str, list[str]] = {}
    for ts, line in lines:
        day = datetime.datetime.fromtimestamp(ts, datetime.UTC).strftime("%Y-%m-%d")
        by_day.setdefault(day, []).append(line)
    for day, day_lines in by_day.items():
        path = directory / f"{ARCHIVE_PREFIX}{day}.jsonl"
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o640)
        with os.fdopen(fd, "a") as handle:
            handle.write("\n".join(day_lines) + "\n")
    cutoff = (datetime.datetime.now(datetime.UTC) - datetime.timedelta(days=ARCHIVE_DAYS)).strftime("%Y-%m-%d")
    for path in directory.glob(f"{ARCHIVE_PREFIX}*.jsonl"):
        if path.stem[len(ARCHIVE_PREFIX):] < cutoff:
            path.unlink()


def collect(
    cfg: dict[str, str], since: str
) -> tuple[list[dict], float | None, list[tuple[float, str]], int]:
    """Group the user-facing failures logged since `since`.

    Also returns every failure-log line read (with its timestamp) for archive()
    and the number of app-counted sheds left out of the reports.
    """
    result = subprocess.run(
        ["docker", "logs", "--since", since, cfg["caddy"]],
        capture_output=True, text=True, timeout=120,
    )
    if result.returncode != 0:
        sys.exit(f"docker logs {cfg['caddy']} failed: {result.stderr.strip()[:300]}")
    counts: Counter[tuple[str, ...]] = Counter()
    first: dict[tuple[str, ...], float] = {}
    last: dict[tuple[str, ...], float] = {}
    samples: dict[tuple[str, ...], list[str]] = {}
    readiness_details: dict[tuple[str, ...], str] = {}
    lead_failures: dict[tuple[str, ...], set[str]] = {}
    handoff_routes: dict[tuple[str, ...], set[str]] = {}
    newest: float | None = None
    failure_lines: list[tuple[float, str]] = []
    app_counted = 0
    for line in (result.stdout + "\n" + result.stderr).splitlines():
        start = line.find("{")
        if start < 0:
            continue
        try:
            event = json.loads(line[start:])
        except ValueError:
            continue
        ts = event.get("ts")
        if not isinstance(ts, (int, float)):
            continue
        newest = ts if newest is None else max(newest, ts)
        if event.get("logger") == FAILURE_LOGGER:
            failure_lines.append((ts, line[start:]))
        if not is_reportable_failure(event):
            continue
        if is_app_counted(event):
            app_counted += 1
            continue
        key = group_key(event)
        counts[key] += 1
        first[key] = min(first.get(key, ts), ts)
        phase = event.get("upstream_lead_failure")
        route = event.get("edge_path")
        route_kind = WARMUP_ROUTES.get(route) if isinstance(route, str) else None
        if isinstance(phase, str) and LEAD_FAILURE.fullmatch(phase):
            lead_failures.setdefault(key, set()).add(phase)
        if route_kind:
            handoff_routes.setdefault(key, set()).add(route_kind)
        if ts >= last.get(key, ts):
            last[key] = ts
            detail = readiness_detail(event)
            if detail:
                readiness_details[key] = detail
            else:
                readiness_details.pop(key, None)
        rid = event.get("edge_ingress_request_id") or event.get("edge_request_id")
        if isinstance(rid, str) and len(samples.setdefault(key, [])) < SAMPLE_IDS:
            samples[key].append(rid)
    drain = drain_state(cfg)
    reports = []
    for key, count in counts.items():
        record: dict[str, object] = {k: v for k, v in zip(KEY_NAMES, key) if v}
        record.update({
            "reportedBy": cfg["node"],
            "drainAtReport": drain,
            "occurrences": count,
            "edgeWindowStartedAt": iso(first[key]),
            "edgeWindowEndedAt": iso(last[key]),
            "edgeRequestIds": ",".join(samples.get(key, [])),
        })
        receipt: dict[str, str | list[str]] = {}
        if key in readiness_details:
            receipt["upstreamReadinessDetail"] = readiness_details[key]
        if key in lead_failures:
            receipt["leadFailurePhases"] = sorted(lead_failures[key])
        if key in handoff_routes:
            receipt["handoffRoutes"] = sorted(handoff_routes[key])
        if receipt:
            record["hostRuntimeReceipt"] = receipt
        message = ADMISSION_MESSAGE if record.get("surface") == "peer-admission" else MESSAGE
        reports.append({"level": "error", "message": message, "metadata": [record]})
    return reports, newest, failure_lines, app_counted


USER_AGENT = "unbottled-ha-edge-report/1"
# A public page that hands out the guest lead cookie the API requires.
LEAD_PAGE = "/en-US/story"


def request(cfg, peer, path, body=None, cookie=None):
    """The peer connection pins the IP while Host, SNI and verification use its public name."""
    headers = {"User-Agent": USER_AGENT}
    if cookie:
        headers["Cookie"] = cookie
    if body is not None:
        headers["Content-Type"] = "application/json"
    method = "POST" if body is not None else "GET"
    try:
        if peer:
            conn = http.client.HTTPSConnection(cfg["domain"], timeout=8)
            conn._create_connection = lambda addr, timeout, source: socket.create_connection(
                (cfg["peer"], addr[1]), timeout, source
            )
            try:
                conn.request(method, path, body=body, headers=headers)
                response = conn.getresponse()
                return response.status, response.headers
            finally:
                conn.close()
        req = urllib.request.Request(cfg["app_url"].rstrip("/") + path, data=body,
                                     headers=headers, method=method)
        with urllib.request.urlopen(req, timeout=8) as response:
            return response.status, response.headers
    except urllib.error.HTTPError as error:
        return error.code, error.headers
    except (OSError, http.client.HTTPException, urllib.error.URLError) as error:
        print(f"{'peer' if peer else 'local'} report request failed: {type(error).__name__}", file=sys.stderr)
        return 0, {}


def deliver(cfg, report, cookies, unavailable):
    for target in ("local", "peer"):
        peer = target == "peer"
        if target in unavailable or (peer and not (cfg["domain"] and cfg["peer"])):
            continue
        if not cookies.get(target):
            status, headers = request(cfg, peer, LEAD_PAGE)
            values = headers.get_all("Set-Cookie", []) if 200 <= status < 300 else []
            cookies[target] = next((v.split(";", 1)[0] for v in values
                                    if v.startswith("lead_id") and "=" in v), None)
        if cookies[target]:
            status, _ = request(cfg, peer, "/api/en-GLOBAL/vibe/logger/error-monitor/client-log",
                                json.dumps(report).encode(), cookies[target])
            if 200 <= status < 300:
                return True
            if status == 401:
                cookies[target] = None
            print(f"{target} report POST status={status}", file=sys.stderr)
        unavailable.add(target)
    return False


def spool(db):
    db.execute("CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY, payload TEXT NOT NULL)")
    db.execute("CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)")


def load_setting(db, key, fallback):
    row = db.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    return json.loads(row[0]) if row else fallback


def save_setting(db, key, value):
    db.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", (key, json.dumps(value)))


def store_reports(db, reports):
    db.executemany("INSERT INTO reports(payload) VALUES (?)", ((json.dumps(r),) for r in reports))


def drain(db, cfg):
    unavailable = set()
    cookies = load_setting(db, "cookies", {})
    sent = 0
    for rid, payload in db.execute("SELECT id,payload FROM reports ORDER BY id LIMIT ?", (MAX_PENDING,)).fetchall():
        if not deliver(cfg, json.loads(payload), cookies, unavailable):
            break
        with db:
            db.execute("DELETE FROM reports WHERE id=?", (rid,))
        sent += 1
    count, = db.execute("SELECT count(*) FROM reports").fetchone()
    warned = load_setting(db, "overflow_alerted", False)
    if count > MAX_PENDING and not warned:
        message = f"{count} pending host reports on {cfg['node']}. Both delivery paths need inspection. All reports remain queued."
        result = subprocess.run([cfg["mailer"], "HA reporting backlog", message], check=False)
        warned = result.returncode == 0
        if not warned:
            print("Spool overflow alert delivery failed", file=sys.stderr)
    with db:
        save_setting(db, "cookies", cookies)
        save_setting(db, "overflow_alerted", count > MAX_PENDING and warned)
    return sent, count


def main() -> None:
    dry_run = "--dry-run" in sys.argv[1:]
    cfg = settings(load_env())
    state_path = Path(cfg["state"])
    # Keep the previous JSON state until the SQLite import and cursor commit together.
    path = state_path.with_suffix(".sqlite3")
    os.umask(0o077)
    if not dry_run:
        path.parent.mkdir(parents=True, exist_ok=True)
    if dry_run and path.exists():
        db = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    else:
        db = sqlite3.connect(":memory:" if dry_run else path, timeout=30)
        spool(db)
    with db:
        initialized = load_setting(db, "initialized", False)
        legacy = json.loads(state_path.read_text()) if not initialized and state_path.is_file() else {}
        now = datetime.datetime.now(datetime.UTC)
        since = load_setting(db, "since", legacy.get("since") or iso((now - FIRST_RUN_LOOKBACK).timestamp()))
        reports, newest, failure_lines, app_counted = collect(cfg, since)
        if dry_run:
            queued = [json.loads(row[0]) for row in db.execute("SELECT payload FROM reports ORDER BY id LIMIT ?", (MAX_PENDING,))]
            print(json.dumps(queued + ([] if initialized else legacy.get("pending", [])) + reports, indent=2))
            print(f"{len(failure_lines)} failure-log line(s) would be archived", file=sys.stderr)
            return
        if not initialized:
            store_reports(db, legacy.get("pending", []))
            save_setting(db, "cookies", {"local": legacy.get("cookie")})
            save_setting(db, "initialized", True)
        if failure_lines:
            archive(cfg, failure_lines)
        store_reports(db, reports)
        save_setting(db, "since", iso(newest + 0.000001) if newest is not None else since)
    sent, left = drain(db, cfg)
    db.close()
    if sent or left or app_counted:
        print(f"edge report: {sent} groups sent, {left} pending, {app_counted} sheds counted by the app")


if __name__ == "__main__":
    main()
