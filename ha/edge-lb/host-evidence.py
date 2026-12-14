#!/usr/bin/env python3
"""Archive failure lines per UTC day and enqueue container and edge drift incidents."""
from contextlib import ExitStack, closing
import datetime
import fcntl
import gzip
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import queue
import threading
import sqlite3
import subprocess
import sys
import time
from urllib.parse import urlsplit

spec = importlib.util.spec_from_file_location(
    "edge_report", Path(__file__).with_name("edge-503-report.py")
)
reporter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reporter)
LEVEL = re.compile(r"\b(?:ERROR|WARN(?:ING)?|FATAL|PANIC)\b", re.I)
ANSI = re.compile(r"\x1b\[[0-9;]*m")
LOG_TIMESTAMP = re.compile(r"^\d{4}-\d\d-\d\dT")
REMOVAL_ERROR = re.compile(
    r"\b(?:is being removed|marked for removal|removal .* is already in progress"
    r"|container .* is not running|error grabbing logs: .*no such file or directory)\b",
    re.I,
)


def command(*args):
    return subprocess.check_output(args, stderr=subprocess.DEVNULL, timeout=30)


def snapshot(name):
    fields = "{{json .State}}|{{.Id}}|{{.RestartCount}}"
    result = subprocess.run(
        ["docker", "inspect", "-f", fields, name], capture_output=True, timeout=15
    )
    if result.returncode:
        if b"No such" in result.stderr:
            return {"status": "missing"}
        raise RuntimeError(
            f"Docker inspect failed for {name}: {result.stderr.decode(errors='replace').strip()}"
        )
    state, identity, restarts = result.stdout.decode().strip().rsplit("|", 2)
    s = json.loads(state)
    return dict(
        status=s["Status"],
        id=identity,
        restarts=int(restarts),
        started=s["StartedAt"],
        oom=s["OOMKilled"],
        exit=s["ExitCode"],
    )


def changed(old, new):
    return new != old and (old is not None or new["status"] != "running")


def clean_replacement(old, new, receipt):
    return (
        old is not None
        and old.get("id") != new.get("id")
        and receipt == [old.get("id"), new.get("id")]
        and all(
            state["status"] == "running"
            and state["restarts"] == 0
            and not state["oom"]
            and state["exit"] == 0
            for state in (old, new)
        )
    )


def drift(env, cfg):
    caddy = cfg["caddy"]
    ex = ["docker", "exec", caddy]
    live = json.loads(command(*ex, "wget", "-qO-", "http://127.0.0.1:2019/config/"))
    if cfg["node"] == "s1":
        mounts = json.loads(
            command("docker", "inspect", "-f", "{{json .Mounts}}", caddy)
        )
        target = "/etc/caddy/Caddyfile"
        source = next(m["Source"] for m in mounts if m["Destination"] == target)
        source_stat = os.stat(source)
        inode = command(*ex, "stat", "-Lc", "%d:%i", target).decode().strip()
        if inode != f"{source_stat.st_dev}:{source_stat.st_ino}":
            return "Caddyfile bind mount points at a different inode"
        if (
            hashlib.sha256(Path(source).read_bytes()).digest()
            != hashlib.sha256(command(*ex, "cat", target)).digest()
        ):
            return "Caddyfile content differs from its bind source"
    else:
        target = "/config/caddy/Caddyfile.autosave"
        if live != json.loads(command(*ex, "cat", "/config/caddy/autosave.json")):
            return "Proxy JSON on disk differs from live configuration"
        name = env.get("HA_EDGE_LABEL_CONTAINER", "next-vibe-edge")
        labels = json.loads(
            command("docker", "inspect", "-f", "{{json .Config.Labels}}", name)
        )
        opts = [
            "docker",
            "compose",
            "-p",
            labels["com.docker.compose.project"],
            "--project-directory",
            labels["com.docker.compose.project.working_dir"],
        ]
        for path in labels["com.docker.compose.project.config_files"].split(","):
            opts.extend(["-f", path])
        service = labels["com.docker.compose.service"]
        config = json.loads(command(*opts, "config", "--format", "json"))
        expected = config["services"][service].get("labels", {})
        if {
            k: v.replace("$$", "$")
            for k, v in expected.items()
            if k.startswith("caddy")
        } != {k: v for k, v in labels.items() if k.startswith("caddy")}:
            return "Compose Caddy labels differ from the running edge service"
    adapted = json.loads(
        command(*ex, "caddy", "adapt", "--adapter", "caddyfile", "--config", target)
    )
    if cfg["node"] == "s2":
        # Docker Proxy adds its admin listener after adapting. The adapter also
        # hides its input filename, which differs when reading the saved copy.
        if "admin" not in adapted and set(live.get("admin", {})) == {"listen"}:
            live.pop("admin")

        def normalize(obj):
            if isinstance(obj, dict):
                if obj.get("handler") == "file_server" and isinstance(
                    obj.get("hide"), list
                ):
                    obj["hide"] = sorted(
                        "./Caddyfile" if v == target else v for v in obj["hide"]
                    )
                for value in obj.values():
                    normalize(value)
            elif isinstance(obj, list):
                for value in obj:
                    normalize(value)

        normalize(adapted)
        normalize(live)
    return (
        ""
        if live == adapted
        else "Adapted disk configuration differs from the running edge"
    )


PG_LEVEL = re.compile(
    r"^(?:(?:\d{4}-\d\d-\d\d [^\[]+)?\[\d+\]\s+"
    r"(?:sqlstate=(?P<sqlstate>[0-9A-Z]{5})\s+)?"
    r"(?:\S+@\S+ app=(?P<app>[^\r\n]*?) )?)?"
    r"(ERROR|WARNING|FATAL|PANIC|LOG|DETAIL|HINT|STATEMENT|CONTEXT|NOTICE|INFO|DEBUG[1-5]?):\s*(.*)"
)
PG_SQLSTATE = re.compile(r"^([0-9A-Z]{5}):\s+")
PG_APPLICATIONS = frozenset(
    {
        "psql",
        "pg_dump",
        "pg_restore",
        "vibe-app",
        "vibe-app-long",
        "vibe-app-guest",
        "vibe-tasks",
        "ha-app-readiness",
    }
)
PG_DIAGNOSTIC_DETAILS = (
    ("canceling statement due to statement timeout", "statement-timeout"),
    ("canceling statement due to lock timeout", "lock-timeout"),
    ("canceling statement due to user request", "user-request"),
    (
        "could not identify an ordering operator for type ",
        "ordering-operator-missing",
    ),
)
NODE_WARNING = re.compile(r"^\(node:\d+\) (?:\[([A-Z0-9_]+)\] )?(\w*Warning):")
NODE_WARNING_CODE = re.compile(
    r"DEP\d{4}|AISDK_[A-Z0-9_]{1,48}|MODULE_TYPELESS_PACKAGE_JSON"
)
NODE_WARNING_KINDS = frozenset(
    {
        "Warning",
        "DeprecationWarning",
        "ExperimentalWarning",
        "SecurityWarning",
        "TimeoutOverflowWarning",
        "MaxListenersExceededWarning",
    }
)
PG_CAUSES = (
    (r"^column .* does not exist", "undefined column"),
    (r"^relation .* does not exist", "undefined relation"),
    (r"^function .* does not exist", "undefined function"),
    (r"ambiguous|is not unique", "ambiguous reference"),
    (r"^invalid input syntax", "invalid input"),
    (r"^syntax error", "syntax error"),
    (r"^current transaction is aborted", "aborted transaction"),
    (r"^division by zero", "division by zero"),
    (r"^canceling statement", "statement canceled"),
    (r"^duplicate key", "duplicate key"),
    (r"^password authentication failed", "authentication failed"),
    (r"^terminating connection", "connection terminated"),
)
CADDY_MESSAGES = {
    "aborting with incomplete response": "incomplete response",
    "failed to closed connections after delay": "delayed stream close",
    "challenge failed": "certificate challenge failed",
    "validating authorization": "certificate authorization failed",
    "could not get certificate from issuer": "certificate issuance failed",
    "stapling OCSP": "OCSP stapling",
    "HTTP/2 skipped because it requires TLS": "HTTP/2 listener configuration",
    "HTTP/3 skipped because it requires TLS": "HTTP/3 listener configuration",
    "setting HTTP/3 Alt-Svc header": "HTTP/3 Alt-Svc header",
}
LISTENER_ADDRESS = re.compile(r".*:(\d{1,5})")
CADDY_SERVER_NAME = re.compile(r"srv\d{1,3}")
TLS_ERROR_IDENTIFIER = re.compile(
    r"^(?:\[([A-Za-z0-9*._-]+)\]\s+(?:Renew|Obtain):|([A-Za-z0-9*._-]+):\s+(?:renewing|obtaining)\s+certificate:)"
)
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)
MEDIA_EXTENSIONS = (".wav", ".mp3", ".mp4", ".webm", ".ogg", ".m4a", ".pcm")
LOCALE_PREFIX = re.compile(r"^/[a-z]{2}(?:-[A-Za-z]{2,6})?(?=/|$)")
PAGE_SECTIONS = {
    "chat": "chat",
    "threads": "chat",
    "create": "studio",
    "media-studio": "studio",
    "story": "story",
    "tools": "tools",
}
AI_DIAGNOSTIC_PATH = re.compile(
    r"^/api/[a-z]{2}(?:-[A-Za-z]{2,6})?/vibe/agent/"
    r"(?:text-to-speech|image-generation|ai-stream/stream)$"
)
ACME_ISSUERS = {
    "acme-v02.api.letsencrypt.org": "letsencrypt",
    "acme-staging-v02.api.letsencrypt.org": "letsencrypt-staging",
    "acme.zerossl.com": "zerossl",
    "dv.acme-v02.api.pki.goog": "google-trust-services",
}
ACME_PHASES = {
    "acct": "account",
    "authz": "authorization",
    "cert": "certificate",
    "chall": "challenge",
    "finalize": "finalize",
    "new-acct": "new-account",
    "new-nonce": "nonce",
    "new-order": "new-order",
    "order": "order",
}
ACME_HTTP_FAILURES = (
    ("context canceled", "canceled"),
    ("deadline exceeded", "timeout"),
    ("timeout", "timeout"),
    ("no such host", "dns"),
    ("connection refused", "connection-refused"),
    ("connection reset", "connection-reset"),
    ("x509:", "server-tls"),
    ("eof", "eof"),
)


def acme_http_retry_details(event):
    details = {"caddyCause": "http-client-retrying"}
    url = event.get("url")
    if isinstance(url, str):
        try:
            parsed = urlsplit(url)
            issuer = ACME_ISSUERS.get(parsed.hostname)
        except ValueError:
            issuer = None
        if issuer and parsed.scheme == "https":
            details["acmeIssuer"] = issuer
            endpoint = parsed.path.removeprefix("/acme/").partition("/")[0]
            phase = ACME_PHASES.get(endpoint.removesuffix("-v3"))
            if phase:
                details["acmePhase"] = phase
    error = event.get("error")
    if isinstance(error, str):
        lower = error.casefold()
        for marker, label in ACME_HTTP_FAILURES:
            if marker in lower:
                details["httpRetryFailure"] = label
                break
    return details


def sanitize_edge_path(value):
    if not isinstance(value, str):
        return None
    path = value.split("?", 1)[0]
    if path in ("/_ha/admit", "/_ha/ready") or AI_DIAGNOSTIC_PATH.fullmatch(path):
        return path
    return None


def classify_upstream_target(upstream):
    if not isinstance(upstream, str) or not upstream:
        return None
    if upstream in ("127.0.0.1:19381", "[::1]:19381"):
        return "origin-loopback"
    if upstream in ("127.0.0.1:19382", "[::1]:19382"):
        return "peer-loopback"
    if upstream.endswith(":443"):
        return "peer-edge"
    if upstream.endswith(":3000"):
        return "app-origin"
    if upstream.endswith(":3099"):
        return "readiness-origin"
    return "other"


def incomplete_response_details(event, error_lower):
    details = {}
    if error_lower.startswith("writing:"):
        details["responsePhase"] = "writing"
    elif error_lower.startswith("reading:"):
        details["responsePhase"] = "reading"
    target = classify_upstream_target(event.get("upstream"))
    if target:
        details["targetClass"] = target
    request = event.get("request")
    if not isinstance(request, dict):
        return details
    protocol = request.get("proto")
    if protocol in ("HTTP/1.0", "HTTP/1.1", "HTTP/2.0", "HTTP/3.0"):
        details["httpProtocol"] = protocol
    method = request.get("method") if isinstance(request.get("method"), str) else ""
    headers = request.get("headers")
    hdrs = (
        {k.lower(): v for k, v in headers.items() if isinstance(k, str)}
        if isinstance(headers, dict)
        else {}
    )
    remote_ip = request.get("remote_ip")
    if remote_ip in ("127.0.0.1", "::1"):
        details["edgeHop"] = "internal-loopback"
    elif hdrs.get("x-ha-relay") == ["1"]:
        details["edgeHop"] = "peer-relay-in"
    else:
        details["edgeHop"] = "public-edge"
    raw_uri = request.get("uri")
    path = raw_uri.split("?", 1)[0] if isinstance(raw_uri, str) else ""
    dest = next(
        (v.lower() for v in (hdrs.get("sec-fetch-dest") or []) if isinstance(v, str)),
        "",
    )
    if path in ("/_ha/admit", "/_ha/ready"):
        req_class = "admission-probe"
    elif hdrs.get("range") and (
        dest in ("audio", "video") or path.lower().endswith(MEDIA_EXTENSIONS)
    ):
        req_class = "media-range"
    elif hdrs.get("rsc") == ["1"] and (
        hdrs.get("next-router-prefetch") == ["1"]
        or hdrs.get("next-router-segment-prefetch")
    ):
        req_class = "rsc-prefetch"
    elif hdrs.get("rsc") == ["1"]:
        req_class = "rsc-navigation"
    elif path.startswith("/ws"):
        req_class = "websocket"
    elif path.startswith("/_next/"):
        req_class = "next-asset"
    elif path.startswith("/api/"):
        req_class = "api"
    elif method in ("GET", "HEAD"):
        req_class = "page"
    else:
        req_class = "other"
    details["requestClass"] = req_class
    if path and req_class in ("page", "rsc-prefetch", "rsc-navigation"):
        localized_path = LOCALE_PREFIX.sub("", path, count=1)
        section = localized_path.removeprefix("/").partition("/")[0]
        details["pageSection"] = PAGE_SECTIONS.get(section, "other" if section else "home")
    return details


def request_uuid(value):
    return value if isinstance(value, str) and UUID_RE.fullmatch(value) else None


def incomplete_response_request_id(event):
    request = event.get("request")
    headers = request.get("headers") if isinstance(request, dict) else None
    if not isinstance(headers, dict):
        return None
    for key, values in headers.items():
        if (
            key.lower() == "x-vibe-edge-request-id"
            and isinstance(values, list)
            and len(values) == 1
        ):
            return request_uuid(values[0])
    return None


def runtime_diagnostic_receipt(role, line, domain):
    """Return bounded reporting labels and safe receipt metadata.

    Never forward SQL, raw request data, IPs, credentials, or third-party TLS names.
    """
    if role == "postgres":
        match = PG_LEVEL.match(line)
        if match:
            prefix_sqlstate, app, source, message = match.groups()
            if source not in ("ERROR", "WARNING", "FATAL", "PANIC"):
                return None
            verbose_sqlstate = PG_SQLSTATE.match(message)
            if verbose_sqlstate:
                message = message[verbose_sqlstate.end():]
            sqlstate = prefix_sqlstate or (verbose_sqlstate[1] if verbose_sqlstate else None)
            cause = next(
                (
                    name
                    for pattern, name in PG_CAUSES
                    if re.search(pattern, message, re.I)
                ),
                "other diagnostic",
            )
            app_class = app if app in PG_APPLICATIONS else ("other" if app else "unspecified")
            details = {"postgresApplication": app_class}
            if sqlstate:
                details["postgresSqlstate"] = sqlstate
            for prefix, diagnostic in PG_DIAGNOSTIC_DETAILS:
                if message.casefold().startswith(prefix):
                    details["postgresDiagnostic"] = diagnostic
                    break
            return (
                "warn" if source == "WARNING" else "error",
                f"PostgreSQL {source}: {cause}",
                details,
                None,
            )
    elif role == "app":
        line = re.sub(r"^\[\d{2}:\d{2}:\d{2}(?:\.\d+)?\]\s*", "", line).lstrip()
        if re.match(
            r"\(node:\d+\) \[AISDK_DEP_IMAGE_CONTENT_PART\] DeprecationWarning:", line
        ):
            return "warn", "AI SDK deprecated image content part", {}, None
        warning = NODE_WARNING.match(line)
        if warning:
            code, kind = warning.groups()
            details = {
                "nodeWarningKind": kind if kind in NODE_WARNING_KINDS else "other"
            }
            if code and NODE_WARNING_CODE.fullmatch(code):
                details["nodeWarningCode"] = code
            return "warn", "Node runtime warning", details, None
        if line.startswith(
            "Error: The Server Reference ID did not match the expected format."
        ):
            return "error", "App renderer rejected an invalid server reference", {}, None
        if "Docker unavailable (continuing without managed DB)" in line and "⚠" in line:
            return "warn", "App startup could not reach Docker for managed database", {}, None
    elif role == "caddy":
        try:
            event = json.loads(line)
        except ValueError:
            return None
        if not isinstance(event, dict):
            return None
        level = event.get("level")
        if level not in ("warn", "error", "fatal", "panic"):
            return None
        level = "warn" if level == "warn" else "error"
        logger = event.get("logger") if isinstance(event.get("logger"), str) else ""
        request = event.get("request")
        host = request.get("host") if isinstance(request, dict) else None
        # A shared edge can serve other applications. Keep their requests and
        # certificate identifiers out of this project's monitor.
        names = [host, event.get("identifier"), event.get("domain")]
        for key in ("identifiers", "sans"):
            if isinstance(event.get(key), list):
                names.extend(event[key])
        if logger == "tls" or logger.startswith("tls."):
            err_text = event.get("error")
            if isinstance(err_text, str):
                tls_match = TLS_ERROR_IDENTIFIER.match(err_text)
                if tls_match:
                    names.append(tls_match.group(1) or tls_match.group(2))
        identified = [
            value.lower().partition(":")[0].removeprefix("*.")
            for value in names
            if isinstance(value, str) and value
        ]
        if identified and not any(
            domain and (name == domain or name.endswith("." + domain))
            for name in identified
        ):
            return None
        message = event.get("msg")
        if message == "handled request":
            if logger != reporter.FAILURE_LOGGER:
                return None  # The same request can also appear in the write log.
            if reporter.is_reportable_failure(event) and not reporter.is_app_counted(
                event
            ):
                return None  # The edge reporter owns this exact failure.
            status = event.get("status")
            if type(status) is not int or not 400 <= status < 600:
                return None
            if reporter.is_app_counted(event):
                surface = "application capacity"
            elif event.get("edge_path") == "/_ha/admit":
                surface = "admission"
            elif (
                event.get("surface") in reporter.NOT_USER_SURFACES
                or event.get("edge_phase") in reporter.NOT_USER_PHASES
            ):
                surface = "health or drain check"
            else:
                surface = "request"
            details = {}
            for src, dst in (
                ("edge_phase", "edgePhase"),
                ("upstream_readiness", "upstreamReadiness"),
                ("surface", "surface"),
            ):
                val = event.get(src)
                if isinstance(val, str) and val:
                    details[dst] = val[:64]
            err_class = event.get("edge_error_class") or event.get(
                "upstream_error_class"
            )
            if isinstance(err_class, str) and err_class:
                details["edgeErrorClass"] = err_class[:64]
            edge_path = sanitize_edge_path(event.get("edge_path"))
            if edge_path:
                details["edgePath"] = edge_path
            probe_detail = reporter.readiness_detail(event)
            if probe_detail:
                details["upstreamReadinessDetail"] = probe_detail
            request_id = (
                request_uuid(event.get("edge_ingress_request_id"))
                or request_uuid(event.get("edge_request_id"))
                or request_uuid(event.get("uuid"))
            )
            return level, f"Caddy {surface} returned HTTP {status}", details, request_id
        if not isinstance(message, str):
            return level, "Caddy runtime diagnostic", {}, None
        cause = CADDY_MESSAGES.get(message)
        details = {}
        if message.startswith("server is listening only on the HTTP port"):
            cause = "HTTP-only listener"
            port = event.get("http_port")
            if type(port) is int and 0 < port <= 65535:
                details["listenerPort"] = str(port)
            server = event.get("server_name")
            if isinstance(server, str) and CADDY_SERVER_NAME.fullmatch(server):
                details["listenerServer"] = server
        elif cause in ("HTTP/2 listener configuration", "HTTP/3 listener configuration"):
            address = event.get("addr")
            listener = LISTENER_ADDRESS.fullmatch(address) if isinstance(address, str) else None
            if listener and 0 < int(listener[1]) <= 65535:
                details["listenerPort"] = listener[1]
        elif message.startswith("Caddyfile input is not formatted"):
            cause = "Caddyfile format"
        elif message == "setting HTTP/3 Alt-Svc header":
            error = event.get("error")
            if isinstance(error, str) and "no port" in error.lower():
                details["altSvcCause"] = "no-advertised-port"
        elif message == "failed to closed connections after delay":
            delay = event.get("delay")
            if type(delay) is int and 0 <= delay <= 86400:
                details["streamCloseDelaySeconds"] = str(delay)
            error = event.get("error")
            if isinstance(error, str):
                lower = error.lower()
                for marker, label in (
                    ("broken pipe", "broken-pipe"),
                    ("connection reset by peer", "connection-reset"),
                    ("use of closed network connection", "closed-connection"),
                    ("timeout", "timeout"),
                    ("eof", "eof"),
                ):
                    if marker in lower:
                        details["streamCloseError"] = label
                        break
        elif message == "HTTP request failed; retrying":
            details = acme_http_retry_details(event)
        elif message == "deactivating authorization":
            details["caddyCause"] = "certificate-authorization-cleanup-failed"
        elif (logger == "tls" or logger.startswith("tls.")) and message == "will retry":
            details["caddyCause"] = (
                "certificate-renewal-retrying"
                if logger == "tls.renew"
                else "certificate-issuance-retrying"
            )
        elif (logger == "tls" or logger.startswith("tls.")) and message == "job failed":
            details["caddyCause"] = "certificate-job-failed"
        elif message == "aborting with incomplete response":
            error = str(event.get("error", "")).lower()
            detail = next(
                (
                    label
                    for marker, label in (
                        ("broken pipe", "broken pipe"),
                        ("stream closed", "stream closed"),
                        ("connection reset by peer", "connection reset by peer"),
                        ("context canceled", "context canceled"),
                        ("client disconnected", "client disconnected"),
                        ("timed out", "timeout"),
                        ("timeout", "timeout"),
                        ("eof", "eof"),
                    )
                    if marker in error
                ),
                "unspecified",
            )
            cause = f"incomplete response ({detail})"
            details = incomplete_response_details(event, error)
            return level, "Caddy " + cause, details, incomplete_response_request_id(event)
        return level, "Caddy " + (cause or "runtime diagnostic"), details, None
    return None


def runtime_diagnostic(role, line, domain):
    """Return bounded reporting labels. Never forward SQL, request data, or TLS names."""
    receipt = runtime_diagnostic_receipt(role, line, domain)
    return (receipt[0], receipt[1]) if receipt else None


def local_drain_active(cfg):
    return cfg["node"] in reporter.drain_state(cfg).split(",")


def record_log_gap(db, name, start, end, reason):
    day = datetime.datetime.fromtimestamp(end, datetime.UTC).date().isoformat()
    message = f"Known deploy gap for {name}: {reason}"
    db.execute(
        "INSERT INTO lines(day,source,line) VALUES (?,?,?)",
        (day, name, json.dumps({"message": message, "since": start, "until": end})),
    )
    print(message, flush=True)


def deploy_log_gap(name, start, end, error, cfg, before):
    if "no such container" in error.lower():
        return "Docker could not find the app container"
    # Docker failures unrelated to a disappearing container remain errors,
    # even with a drain marker or a recent replacement.
    if error and not REMOVAL_ERROR.search(error):
        return None
    if cfg and local_drain_active(cfg):
        return "local deploy drain is active"
    if before:
        current = snapshot(name)
        if current["status"] == "missing":
            return "the app container disappeared during collection"
        if current["id"] != before["id"]:
            started = datetime.datetime.fromisoformat(current["started"]).timestamp()
            if start <= started < end + 1:
                return "the app container was recreated within the collection window"
    return None


def collect_logs(db, name, start, end, role="app", cfg=None, before=None, *, archive_only=False):
    # console.warn/error use stderr and can have no severity word. Preserve
    # multiline stacks on that stream. Filter stdout for explicit severities.
    proc = subprocess.Popen(
        [
            "docker",
            "logs",
            "--timestamps",
            "--since",
            str(start),
            "--until",
            str(end),
            name,
        ],
        text=True,
        errors="replace",
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    pending = queue.Queue(maxsize=256)

    def read(stream, stderr):
        try:
            for line in stream:
                if stderr or "⚠" in line or LEVEL.search(ANSI.sub("", line)):
                    pending.put((line, stderr))
        finally:
            stream.close()
            pending.put(None)

    readers = [
        threading.Thread(target=read, args=(proc.stdout, False), daemon=True),
        threading.Thread(target=read, args=(proc.stderr, True), daemon=True),
    ]
    for reader in readers:
        reader.start()
    groups = {}
    docker_errors = []
    completed = 0
    while completed < len(readers):
        item = pending.get()
        if item is None:
            completed += 1
            continue
        line, stderr = item
        if LOG_TIMESTAMP.match(line):
            timestamp, _, content = line.rstrip().partition(" ")
            clean_content = ANSI.sub("", content)
            receipt = (
                runtime_diagnostic_receipt(role, clean_content, cfg["domain"])
                if cfg and not archive_only
                else None
            )
            if receipt:
                level, message, details, request_id = receipt
                key = (level, message, tuple(sorted(details.items())))
                count, first, last, sample_ids = groups.get(
                    key, (0, timestamp, timestamp, [])
                )
                if (
                    request_id
                    and request_id not in sample_ids
                    and len(sample_ids) < reporter.SAMPLE_IDS
                ):
                    sample_ids.append(request_id)
                groups[key] = (
                    count + 1,
                    min(timestamp, first),
                    max(timestamp, last),
                    sample_ids,
                )
            if role == "app":
                db.execute(
                    "INSERT INTO lines(day,source,line) VALUES (?,?,?)",
                    (line[:10], name, line.rstrip()),
                )
        elif stderr and line.strip():
            docker_errors.append(line.rstrip())
    code = proc.wait()
    if code:
        error = "\n".join(docker_errors).strip()
        reason = (
            deploy_log_gap(name, start, end, error, cfg, before)
            if code > 0 and role == "app"
            else None
        )
        if not reason:
            raise RuntimeError(
                f"docker logs failed for {name} (exit {code}): {error or 'no Docker stderr'}"
            )
        record_log_gap(db, name, start, end, reason)
    # The app keeps the existing fingerprint and stores the latest sample.
    for (level, message, detail_items), (count, first, last, sample_ids) in sorted(
        groups.items(), key=lambda item: item[1][2]
    ):
        metadata = {
            "reportedBy": cfg["node"],
            "container": name,
            "occurrences": count,
            "firstSeen": first,
            "lastSeen": last,
        }
        if detail_items:
            metadata["hostRuntimeReceipt"] = dict(detail_items)
        if sample_ids:
            metadata["edgeRequestIds"] = ",".join(sample_ids)
        reporter.store_reports(
            db,
            [
                {
                    "level": level,
                    "message": message,
                    "metadata": [metadata],
                }
            ],
        )
        if role != "app":
            db.execute(
                "INSERT INTO lines(day,source,line) VALUES (?,?,?)",
                (
                    last[:10],
                    name,
                    json.dumps({"level": level, "message": message, **metadata}),
                ),
            )


def export_rotated(db, env, day):
    """Recover severity lines from the outgoing containers' combined-stream logs."""
    app = env["HA_APP_CONTAINER"]
    directory = Path(env.get("LOG_ARCHIVE_DIR") or Path(env["HA_APP_DIR"]) / "logs")
    db.execute("CREATE TEMP TABLE exported(line TEXT PRIMARY KEY)")
    db.execute(
        "INSERT OR IGNORE INTO exported SELECT line FROM lines WHERE day=? AND source=?",
        (day, app),
    )
    date_key = day.replace("-", "")
    for path in sorted(directory.glob("app-*.log*")):
        archive = re.fullmatch(r"app-(\d{8})-\d{6}\.log(\.gz)?", path.name)
        if not archive or archive[1] < date_key:
            continue
        opener = gzip.open if archive[2] else open
        with opener(path, "rt", errors="replace") as log:
            for line in log:
                if not line.startswith(day + "T") or not LEVEL.search(
                    ANSI.sub("", line)
                ):
                    continue
                line = line.rstrip()
                if db.execute(
                    "INSERT OR IGNORE INTO exported VALUES(?)", (line,)
                ).rowcount:
                    yield {"source": app, "line": line}
        # A deploy archive spans the lifetime of the outgoing container.
        if archive[1] > date_key:
            break


def monitor(env, cfg, db, private, start, end, replacement):
    def incident(message, data):
        reporter.store_reports(
            db,
            [
                {
                    "level": "error",
                    "message": message,
                    "metadata": [{"reportedBy": cfg["node"], **data}],
                }
            ],
        )

    for name in dict.fromkeys(
        [env["HA_APP_CONTAINER"], env["HA_LOCAL_PG"], cfg["caddy"]]
    ):
        new = snapshot(name)
        old = reporter.load_setting(db, "container:" + name, None)
        # Docker clears OOMKilled after a successful automatic restart.
        events = command(
            "docker",
            "events",
            "--since",
            str(start),
            "--until",
            str(end),
            "--filter",
            "type=container",
            "--filter",
            "container=" + name,
            "--filter",
            "event=oom",
            "--filter",
            "event=die",
            "--format",
            "{{json .}}",
        )
        failures = []
        for raw in events.splitlines():
            e = json.loads(raw)
            code = e.get("Actor", {}).get("Attributes", {}).get("exitCode")
            if e["Action"] == "oom" or code not in (None, "0"):
                failures.append((e["Action"], code))
        if (
            name == env["HA_APP_CONTAINER"]
            and new["status"] == "missing"
            and not failures
            and local_drain_active(cfg)
        ):
            continue  # Keep the prior state to check the replacement receipt.
        day = datetime.datetime.fromtimestamp(end, datetime.UTC).date().isoformat()
        if (
            name == env["HA_APP_CONTAINER"]
            and not failures
            and clean_replacement(old, new, replacement)
        ):
            private.execute(
                "INSERT INTO lines(day,source,line) VALUES (?,?,?)",
                (
                    day,
                    name,
                    json.dumps(
                        {
                            "message": "App replacement passed the deployment canary",
                            "previous": old,
                            "current": new,
                        }
                    ),
                ),
            )
        elif changed(old, new) or failures:
            if new["status"] != "missing":
                tail = subprocess.run(
                    ["docker", "logs", "--tail", "20", "--timestamps", name],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.PIPE,
                    timeout=10,
                )
                for line in tail.stderr.decode(errors="replace").splitlines():
                    private.execute(
                        "INSERT INTO lines(day,source,line) VALUES (?,?,?)",
                        (day, name, line),
                    )
            incident(
                "HA container state changed",
                {
                    "container": name,
                    "previous": old,
                    "current": new,
                    "exitEvents": failures,
                    "stderrArchiveDay": day,
                },
            )
        reporter.save_setting(db, "container:" + name, new)
    try:
        problem = drift(env, cfg)
    except (
        OSError,
        ValueError,
        KeyError,
        StopIteration,
        subprocess.SubprocessError,
    ) as err:
        problem = "Edge configuration inspection failed: " + type(err).__name__
    if problem and reporter.load_setting(db, "config_drift", None) != problem:
        incident("HA edge configuration drift", {"detail": problem})
    reporter.save_setting(db, "config_drift", problem)
    for role, name in (
        ("app", env["HA_APP_CONTAINER"]),
        ("postgres", env["HA_LOCAL_PG"]),
        ("caddy", cfg["caddy"]),
    ):
        current = snapshot(name)
        if current["status"] != "missing":
            collect_logs(private, name, start, end, role, cfg, current)
        elif role == "app":
            record_log_gap(private, name, start, end, "app container is missing")


def main():
    os.umask(0o077)
    env = reporter.load_env()
    cfg = reporter.settings(env)
    if sys.argv[1:] == ["--check-drift"]:
        problem = drift(env, cfg)
        print(problem or "Running configuration matches disk")
        return int(bool(problem))
    path = Path(cfg["state"]).with_suffix(".sqlite3")
    directory = Path(cfg["archive"])
    directory.mkdir(parents=True, exist_ok=True)
    path.parent.mkdir(parents=True, exist_ok=True)
    evidence = directory / "host-evidence.sqlite3"
    if len(sys.argv) == 3 and sys.argv[1] == "--export":
        day = datetime.date.fromisoformat(sys.argv[2]).isoformat()
        until = int(
            datetime.datetime.combine(
                datetime.date.fromisoformat(day) + datetime.timedelta(days=1),
                datetime.time(),
                datetime.UTC,
            ).timestamp()
        )
        with sqlite3.connect(f"file:{path}?mode=ro", uri=True) as queue:
            if reporter.load_setting(queue, "monitor_since", 0) < until:
                sys.exit("Host has not collected through the end of that UTC day")
        with sqlite3.connect(f"file:{evidence}?mode=ro", uri=True) as db:
            for source, line in db.execute(
                "SELECT source,line FROM lines WHERE day=? ORDER BY rowid", (day,)
            ):
                print(json.dumps({"source": source, "line": line}))
            for record in export_rotated(db, env, day):
                print(json.dumps(record))
        edge = directory / f"{reporter.ARCHIVE_PREFIX}{day}.jsonl"
        if edge.is_file():
            with edge.open() as f:
                for line in f:
                    if 500 <= json.loads(line).get("status", 0) < 600:
                        print(json.dumps({"source": "edge", "line": line.rstrip()}))
        return 0
    deploy_logs = Path(env.get("LOG_ARCHIVE_DIR") or Path(env["HA_APP_DIR"]) / "logs")
    deploy_logs.mkdir(parents=True, exist_ok=True)
    with (deploy_logs / ".app-replacement").open("a+") as receipt, ExitStack() as stack:
        # A deploy holds the lock from before recreation through its canary.
        # Leave the collection cursor untouched while that outcome is pending.
        try:
            fcntl.flock(receipt, fcntl.LOCK_SH | fcntl.LOCK_NB)
        except BlockingIOError:
            print(
                "Known deploy gap: app replacement canary pending; collection deferred",
                flush=True,
            )
            return 0
        receipt.seek(0)
        replacement = receipt.readline(256).split()
        db = stack.enter_context(closing(sqlite3.connect(path, timeout=30)))
        stack.enter_context(db)
        reporter.spool(db)
        db.execute("ATTACH DATABASE ? AS archive", (str(evidence),))
        db.execute(
            "CREATE TABLE IF NOT EXISTS archive.lines(day TEXT,source TEXT,line TEXT)"
        )
        db.execute("CREATE INDEX IF NOT EXISTS archive.lines_by_day ON lines(day)")
        # Complete seconds only so successive inclusive Docker windows never overlap.
        end = int(time.time()) - 1
        yesterday = datetime.datetime.now(datetime.UTC).date() - datetime.timedelta(
            days=1
        )
        first = int(
            datetime.datetime.combine(
                yesterday, datetime.time(), datetime.UTC
            ).timestamp()
        )
        start = reporter.load_setting(db, "monitor_since", first)
        if start >= end:
            return 0
        if not reporter.load_setting(db, "monitor_since", None):
            # Archive available historical stdout. Container events only establish a baseline on installation.
            app = env["HA_APP_CONTAINER"]
            current = snapshot(app)
            if current["status"] != "missing":
                collect_logs(
                    db, app, start, end - 60, cfg=cfg, before=current, archive_only=True
                )
            else:
                record_log_gap(db, app, start, end - 60, "app container is missing")
            start = end - 60
        monitor(env, cfg, db, db, start, end, replacement)
        reporter.save_setting(db, "monitor_since", end)
        cutoff = (
            datetime.datetime.now(datetime.UTC).date() - datetime.timedelta(days=30)
        ).isoformat()
        db.execute("DELETE FROM archive.lines WHERE day<?", (cutoff,))
    return 0


if __name__ == "__main__":
    sys.exit(main())
