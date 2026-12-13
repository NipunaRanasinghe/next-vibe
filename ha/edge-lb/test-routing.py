"""Replay the production Caddy snippets with two isolated local origins.

Usage: python3 ha/edge-lb/test-routing.py /path/to/caddy
"""
import concurrent.futures
import gzip
import http.client
import json
import os
import socket
import ssl
import struct
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


class App(BaseHTTPRequestHandler):
    def do_GET(self):
        self.respond()

    def do_HEAD(self):
        self.respond()

    def do_POST(self):
        self.respond()

    def log_message(self, *args):
        pass

    def respond(self):
        server = self.server
        if urlsplit(self.path).path == "/ws":
            if self.headers.get("Upgrade") == "websocket" and not self.headers.get("X-Fixture-WS-Reject"):
                self.protocol_version = "HTTP/1.1"
                self.send_response(101)
                self.send_header("Connection", "Upgrade")
                self.send_header("Upgrade", "websocket")
                self.send_header("Sec-WebSocket-Accept", "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=")
            else:
                self.send_response(401)
                self.send_header("Content-Length", "0")
            self.end_headers()
            self.close_connection = True
            return
        probe = self.path in ("/_ha/ready", "/_ha/admit")
        if probe:
            server.probes.append((
                self.command, self.headers.get("Content-Length"),
                self.headers.get("Cookie"), self.headers.get("Authorization"),
            ))
            ready = server.ready or (
                server.steal_check_ready and self.headers.get("X-HA-Steal-Check") == "1"
            )
            if server.probe_delay:
                time.sleep(server.probe_delay)
            if server.probe_disconnect:
                self.close_connection = True
                return
            body = b"ready" if ready else b"unavailable"
            status = 200 if ready else server.failure_status
        else:
            payload = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            body = json.dumps([self.command, self.path, payload.decode(), self.headers.get("Cookie")]).encode()
            server.calls.append((self.command, self.path))
            status = server.page_status
            if self.path == "/fixture-incomplete-response":
                server.incomplete_edge_id = self.headers.get("X-Vibe-Edge-Request-Id")
                self.send_response(200)
                self.send_header("Content-Length", "500000")
                self.end_headers()
                self.wfile.write(b"partial" * 32_000)
                return
            if server.page_failures > 0:
                server.page_failures -= 1
                status = 503
            if self.path == "/api/en-US/open-stream":
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Content-Length", "6")
                self.end_headers()
                self.wfile.write(b"one")
                self.wfile.flush()
                server.stream_started.set()
                if server.stream_release.wait(timeout=5):
                    self.wfile.write(b"two")
                return
        self.send_response(status)
        self.send_header("X-HA-Upstream", server.name)
        if status == 503 and self.path == "/api/en-GLOBAL/analytics/web-vitals":
            self.send_header("X-HA-Lead-Failure", "lookup:checkout")
        if not probe and status == 503 and server.pre_dispatch:
            self.send_header("X-HA-Request-Outcome", "pre-dispatch")
            self.send_header("Retry-After", "1")
        if not probe and status == 503 and server.capacity_retry_after:
            self.send_header("X-HA-Readiness", "v1-anonymous-render-capacity")
            self.send_header("X-HA-Readiness-Detail", "renderer-capacity-network")
            self.send_header("Retry-After", server.capacity_retry_after)
        if probe and server.reason:
            self.send_header("X-HA-Readiness", "v1-ready" if ready else server.reason)
            if not ready and server.reason == "v1-db-unavailable":
                self.send_header("X-HA-Readiness-Detail", "db-connect-ETIMEDOUT")
            if not ready and server.reason == "v1-renderer-cpu-steal":
                self.send_header("X-HA-Readiness-Detail", "renderer-deadline-cpu-steal-63pct-850ms")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            try:
                self.wfile.write(body)
            except BrokenPipeError:
                if not probe:
                    raise


def backend(name):
    server = ThreadingHTTPServer(("127.0.0.1", 0), App)
    server.name = name
    server.ready = True
    server.failure_status = 503
    server.reason = "v1-db-unavailable"
    server.probe_disconnect = False
    server.probe_delay = 0
    server.steal_check_ready = False
    server.page_status = 200
    server.page_failures = 0
    server.pre_dispatch = False
    server.capacity_retry_after = None
    server.calls = []
    server.probes = []
    server.stream_started = threading.Event()
    server.stream_release = threading.Event()
    server.incomplete_edge_id = None
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def address(port):
    return f"127.0.0.1:{port}"


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def run(caddy, work):
    own, peer, warm = backend("own"), backend("peer"), backend("warm")
    origin, ingress, s1_ingress, peer_ingress, peer_lane, h2_ingress = [free_port() for _ in range(6)]
    local_app = address(own.server_port)
    subprocess.run([
        "openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1",
        "-keyout", str(work / "h2.key"), "-out", str(work / "h2.crt"),
        "-days", "1", "-nodes", "-subj", "/CN=localhost",
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    rst_stop = threading.Event()
    rst_srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    rst_srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    rst_srv.bind(("127.0.0.1", 0))
    rst_srv.listen(16)
    rst_srv.settimeout(0.2)
    rst_port = rst_srv.getsockname()[1]

    def serve_rst():
        while not rst_stop.is_set():
            try:
                conn, _ = rst_srv.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            try:
                conn.settimeout(1.0)
                conn.recv(4096)
                time.sleep(0.03)
                conn.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
            except OSError:
                pass
            finally:
                conn.close()

    threading.Thread(target=serve_rst, daemon=True).start()
    hang_srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    hang_srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    hang_srv.bind(("127.0.0.1", 0))
    hang_srv.listen(32)
    hang_srv.settimeout(0.2)
    hang_port = hang_srv.getsockname()[1]
    hang_conns = []

    def serve_hang():
        while not rst_stop.is_set():
            try:
                conn, _ = hang_srv.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            hang_conns.append(conn)

            def drain_body(c):
                c.settimeout(3.0)
                try:
                    while c.recv(4096):
                        pass
                except OSError:
                    pass
                finally:
                    c.close()

            threading.Thread(target=drain_body, args=(conn,), daemon=True).start()

    threading.Thread(target=serve_hang, daemon=True).start()
    (work / "accept.caddy").write_text('header Proxy-Authorization "Bearer fixture"\n')
    (work / "send.caddy").write_text('header_up Proxy-Authorization "Bearer fixture"\n')
    for source in (Path(__file__).parent / "routing").glob("*.caddy"):
        s = source.read_text().replace("/data/ha-routing", str(work)).replace("/data/ha-drain", str(work)).replace("/data/ha-relay", str(work))
        s = s.replace("127.0.0.1:19381", address(origin)).replace("127.0.0.1:19382", address(peer_lane))
        if source.name == "origin.caddy":
            s = s.replace("{args[3]}:3000", address(warm.server_port)).replace("{args[3]}:3099", address(warm.server_port))
        s = s.replace("/data/ha-public", str(work / "public"))
        (work / source.name).write_text(s)
        if source.name == "ingress.caddy":
            (work / "peer-ingress.caddy").write_text(
                s.replace(str(work / "public"), str(work / "peer-public"))
            )
    config = work / "Caddyfile"
    config.write_text(f"""{{ 
    admin off
    auto_https off
}}
http://:{origin} {{
    import {work}/origin.caddy {local_app} {local_app} {local_app} fixture-warm
}}
http://:{ingress} {{
    bind 127.0.0.1
    log unbottled_failures
    import {work}/websocket-access.caddy
    import {work}/api-request-access.caddy
    log_append upstream {{rp.upstream.host}}
    log_append edge_phase {{http.vars.edge_phase}}
    log_append edge_first_failure_status {{http.vars.edge_first_failure_status}}
    log_append edge_replayed {{http.vars.edge_replayed}}
    log_append upstream_readiness {{http.response.header.X-Ha-Readiness}}
    log_append upstream_readiness_detail {{http.response.header.X-Ha-Readiness-Detail}}
    log_append upstream_error_class {{http.response.header.X-Ha-Error-Class}}
    log_append request_content_length {{http.request.header.Content-Length}}
    handle_errors 502 503 504 {{
        log_append edge_error_status {{err.status_code}}
        log_append edge_error_class {{http.vars.edge_error_class}}
        log_append edge_error_id {{http.error.id}}
        log_append edge_error_elapsed_ms {{http.request.duration_ms}}
        import {work}/fresh-admission.caddy
    }}
    handle /_fixture-admission-timeout {{
        route {{
            vars edge_phase local-first-selection
            vars edge_selection_pending 1
            error "timeout awaiting response headers" 504
        }}
    }}
    import {work}/ingress.caddy {local_app} 192.0.2.1 s2
}}
http://:{s1_ingress} {{
    bind 127.0.0.1
    handle_errors 502 503 504 {{
        import {work}/fresh-admission.caddy
    }}
    import {work}/ingress.caddy {local_app} 192.0.2.1 s1
}}
http://:{peer_ingress} {{
    bind 127.0.0.1
    log
    import {work}/websocket-access.caddy
    log_append edge_phase {{http.vars.edge_phase}}
    import {work}/peer-ingress.caddy {address(peer.server_port)} 127.0.0.1 s1
}}
http://:{peer_lane} {{
    bind 127.0.0.1
    route {{
        @assets path /_next/static/*
        reverse_proxy @assets {address(peer_ingress)} {{
            header_up X-HA-Relay 1
            import {work}/send.caddy
        }}
        reverse_proxy {address(peer.server_port)}
    }}
}}
https://:{h2_ingress} {{
    bind 127.0.0.1
    tls {work}/h2.crt {work}/h2.key
    log
    handle_errors 502 503 504 {{
        log_append edge_error_status {{err.status_code}}
        log_append edge_error_class {{http.vars.edge_error_class}}
        log_append edge_error_elapsed_ms {{http.request.duration_ms}}
        import {work}/unavailable.caddy
    }}
    handle /api/en-US/upstream-rst {{
        reverse_proxy 127.0.0.1:{rst_port}
    }}
    handle /api/en-US/stalled-body {{
        reverse_proxy 127.0.0.1:{hang_port}
    }}
}}
""")
    def request(path, method="GET", data=None, headers=None, port=ingress):
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=6)
        conn.request(method, path, body=data, headers={"Cookie": "fixture=1", **(headers or {})})
        response = conn.getresponse()
        body = response.read()
        conn.close()
        return response, body

    with (work / "caddy.log").open("w") as log:
        process = subprocess.Popen([caddy, "run", "--config", str(config)], stdout=log, stderr=log,
                                   env={**os.environ, "XDG_CONFIG_HOME":str(work), "XDG_DATA_HOME":str(work)})
        gate = subprocess.Popen([sys.executable, str(Path(__file__).parent / "switchover-gate.py"), str(work)])
        try:
            for _ in range(100):
                if process.poll() is not None:
                    raise RuntimeError((work/"caddy.log").read_text()[:6000])
                try:
                    response, _ = request("/warmup")
                    if response.status == 200 and response.getheader("X-HA-Upstream") == local_app:
                        break
                except OSError:
                    pass
                time.sleep(.05)
            upgraded_ws = "00000000-0000-4000-8000-000000000001"
            rejected_ws = "00000000-0000-4000-8000-000000000002"
            ws_headers = {
                "Connection": "Upgrade", "Upgrade": "websocket",
                "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
                "Sec-WebSocket-Version": "13",
            }
            response, _ = request(f"/ws?requestId={upgraded_ws}&token=fixture-only", headers=ws_headers)
            assert response.status == 101
            rejected_headers = {**ws_headers, "X-Fixture-WS-Reject": "1"}
            response, _ = request(f"/ws?requestId={rejected_ws}", headers=rejected_headers)
            assert response.status == 401
            response, _ = request("/ws?requestId=invalid-id", headers=rejected_headers)
            assert response.status == 401
            own.calls.clear()
            peer.calls.clear()
            response, body = request("/checkout?q=12", "POST", "signed-payload")
            assert response.status == 200 and response.getheader("X-HA-Upstream") == local_app, (response.status, response.getheaders(), body, own.calls, peer.calls)
            assert json.loads(body) == ["POST", "/checkout?q=12", "signed-payload", "fixture=1"]
            assert own.calls == [("POST", "/checkout?q=12")] and not peer.calls
            preference = work / "prefer-peer.s1"
            preference.touch()
            own.calls.clear()
            response, body = request("/checkout?peer-first", "POST", "signed-once", port=s1_ingress)
            assert response.status == 200 and response.getheader("X-HA-Upstream") == "peer"
            assert json.loads(body)[2] == "signed-once"
            assert not own.calls and peer.calls == [("POST", "/checkout?peer-first")]
            for path in ("/api/en-US/credits", "/robots.txt"):
                response, _ = request(path, port=s1_ingress)
                assert response.status == 200 and response.getheader("X-HA-Upstream") == local_app
            peer.calls.clear()
            own.calls.clear()
            peer.ready = False
            response, body = request("/checkout?peer-unavailable", "POST", "local-once", port=s1_ingress)
            assert response.status == 200 and response.getheader("X-HA-Upstream") == local_app
            assert json.loads(body)[2] == "local-once"
            assert own.calls == [("POST", "/checkout?peer-unavailable")] and not peer.calls
            peer.ready = True
            preference.rename(work / "disabled-prefer-peer.s1")
            # Caddy shares upstream health across the two route fixtures.
            time.sleep(2.2)
            own.calls.clear()
            response, _ = request("/peer-preference-disabled", port=s1_ingress)
            assert response.status == 200 and response.getheader("X-HA-Upstream") == local_app
            own.calls.clear()
            print("PASS: optional peer preference sends the write once, falls back to the local origin, and can be removed without reload.")
            own.ready, own.failure_status, own.reason = False, 503, "v1-renderer-not-listening"
            own.calls.clear()
            response, body = request("/checkout?renderer-starting", "POST", "signed-once")
            assert response.status == 200 and json.loads(body) == ["POST", "/checkout?renderer-starting", "signed-once", "fixture=1"]
            assert not own.calls and peer.calls == [("POST", "/checkout?renderer-starting")]
            peer.calls.clear()
            own.reason = "v1-renderer-cpu-steal"
            response, _ = request("/_ha/admit", port=origin)
            assert response.status == 503 and response.getheader("X-HA-Readiness") == "v1-renderer-cpu-steal"
            assert response.getheader("X-HA-Readiness-Detail") == "renderer-deadline-cpu-steal-63pct-850ms"
            # A forged relay marker from the public side is stripped.
            response, body = request("/checkout?cpu-steal", "POST", "signed-once", headers={"X-HA-Relayed-Data": "1"})
            assert response.status == 200 and json.loads(body) == ["POST", "/checkout?cpu-steal", "signed-once", "fixture=1"]
            assert not own.calls and peer.calls == [("POST", "/checkout?cpu-steal")]
            # A drained or unready peer cannot take the request: the stalled
            # origin admits it instead of answering 503. The peer's own check
            # never asks back.
            response, _ = request("/_ha/admit", port=origin, headers={"X-HA-Steal-Check": "1"})
            assert response.status == 503 and response.getheader("X-HA-Readiness") == "v1-renderer-cpu-steal"
            # A user request the peer edge relayed here is admitted, not bounced.
            response, _ = request("/_ha/admit", port=origin, headers={"X-HA-Relayed-Data": "1"})
            assert response.status == 200 and response.getheader("X-HA-Readiness") == "v1-renderer-cpu-steal-relayed"
            peer.calls.clear()
            own.calls.clear()
            response, body = request("/checkout?relayed-under-steal", "POST", "relayed-once", port=origin, headers={"X-HA-Relayed-Data": "1"})
            assert response.status == 200 and json.loads(body)[2] == "relayed-once", (response.status, body)
            assert own.calls == [("POST", "/checkout?relayed-under-steal")] and not peer.calls
            peer.ready = False
            response, _ = request("/_ha/admit", port=origin)
            assert response.status == 200 and response.getheader("X-HA-Readiness") == "v1-renderer-cpu-steal-peer-closed"
            time.sleep(2.2)
            peer.calls.clear()
            own.calls.clear()
            response, body = request("/checkout?cpu-steal-peer-drained", "POST", "local-once")
            assert response.status == 200 and json.loads(body)[2] == "local-once", (response.status, body)
            assert own.calls == [("POST", "/checkout?cpu-steal-peer-drained")] and not peer.calls
            peer.ready = True
            own.ready = True
            peer.calls.clear()
            # Allow the active health check to clear the deliberate rejection.
            time.sleep(2.2)
            # The two readiness samples overlap: the local origin's nested
            # peer check still sees 200, but both selectors see CPU-steal 503s.
            own.ready = peer.ready = False
            own.reason = peer.reason = "v1-renderer-cpu-steal"
            peer.steal_check_ready = True
            time.sleep(2.2)
            peer.steal_check_ready = False
            own.reason = peer.reason = "v1-db-unavailable"
            own.calls.clear()
            peer.calls.clear()
            own.probes.clear()
            peer.probes.clear()
            badge_route = "/images/badges/example-light.svg"
            badge_file = work / "public" / badge_route.lstrip("/")
            badge_file.parent.mkdir(parents=True, exist_ok=True)
            badge_file.write_bytes(b'<svg xmlns="http://www.w3.org/2000/svg"/>')
            icon_route = "/images/site-icon-white.png"
            icon_file = work / "public" / icon_route.lstrip("/")
            icon_file.write_bytes(b"\x89PNG\r\n\x1a\n")
            response, body = request(badge_route)
            assert response.status == 200 and body == badge_file.read_bytes()
            assert response.getheader("Content-Type") == "image/svg+xml"
            assert response.getheader("Cache-Control") == "public, max-age=0, must-revalidate"
            response, body = request(badge_route, "HEAD")
            assert response.status == 200 and not body
            response, body = request(icon_route + "?dpl=0123456789abcdef0123456789abcdef01234567")
            assert response.status == 200 and body == icon_file.read_bytes()
            assert response.getheader("Content-Type") == "image/png"
            assert response.getheader("Cache-Control") == "public, max-age=0, must-revalidate"
            assert not own.calls and not peer.calls
            spec_probes = (
                "/v2/api.yaml", "/v1/oas.yaml", "/en-GLOBAL/v2/oas.yaml",
                "/v2/openapi", "/v2/spec.yaml", "/v2/swagger", "/v2/api-docs",
            )
            for port in (s1_ingress, ingress):
                for path in spec_probes:
                    response, _ = request(path, port=port)
                    assert response.status == 404, (path, response.status)
                response, body = request("/v2/spec.yaml", "HEAD", port=port)
                assert response.status == 404 and not body
            assert not own.calls and not peer.calls
            refused, _ = request("/api/en-US/cooldown", "POST", "database-closed")
            assert refused.status == 503 and not own.calls and not peer.calls
            peer.ready = True
            for path in ("/en-GLOBAL/docs/api", "/v1/models"):
                response, body = request(path)
                assert response.status == 200 and json.loads(body)[1] == path
            peer.calls.clear()
            response, _ = request("/en-US/cooldown")
            assert response.status == 200 and response.getheader("X-HA-Upstream") == "peer", (
                response.status, response.getheaders(), own.calls, peer.calls,
            )
            response, body = request("/api/en-US/cooldown", "POST", "signed-once", headers={
                "Authorization": "Bearer fixture-user",
            })
            assert response.status == 200 and json.loads(body) == [
                "POST", "/api/en-US/cooldown", "signed-once", "fixture=1",
            ], (response.status, body, own.calls, peer.calls)
            assert not own.calls and peer.calls == [("GET", "/en-US/cooldown"), ("POST", "/api/en-US/cooldown")]
            peer.ready = False
            own.ready = True
            preference.touch()
            response, body = request("/api/en-US/cooldown", "POST", "local-once", port=s1_ingress)
            assert response.status == 200 and json.loads(body)[2] == "local-once"
            assert own.calls == [("POST", "/api/en-US/cooldown")]
            own.page_status = 503
            response, body = request("/api/en-US/cooldown", "POST", "do-not-replay", port=s1_ingress)
            assert response.status == 503 and json.loads(body)[2] == "do-not-replay"
            assert own.calls == [("POST", "/api/en-US/cooldown")] * 2
            assert peer.calls == [("GET", "/en-US/cooldown"), ("POST", "/api/en-US/cooldown")]
            assert refused.getheader("X-HA-Request-Outcome") == "pre-dispatch"
            assert refused.getheader("X-HA-Readiness") == "v1-db-unavailable"
            assert refused.getheader("X-HA-Readiness-Detail") == "db-connect-ETIMEDOUT"
            assert own.probes and peer.probes and all(
                method == "GET" and length in (None, "0") and cookie is None and auth is None
                for method, length, cookie, auth in own.probes + peer.probes
            )
            own.page_status = 200
            preference.rename(work / "disabled-prefer-peer.s1")
            peer.ready = True
            time.sleep(2.2)
            assert any(
                '"edge_selection_rechecked":"true"' in line
                and '"/api/en-US/cooldown"' in line and '"status":200' in line
                for line in (work / "caddy.log").read_text().splitlines()
            ), "write must pass fresh admission while both cached upstreams are unavailable"
            print("PASS: after simultaneous CPU-steal refusals, both preferences recheck readiness before dispatching a write once.")
            own.ready = False
            own.calls.clear()
            peer.calls.clear()
            response, body = request("/_fixture-admission-timeout", "POST", "send-once")
            assert response.status == 200 and json.loads(body)[2] == "send-once", (response.status, body)
            assert not own.calls and peer.calls == [("POST", "/_fixture-admission-timeout")]
            peer.ready = False
            peer.calls.clear()
            response, _ = request("/_fixture-admission-timeout", "POST", "never-send")
            assert response.status == 503 and response.getheader("X-HA-Request-Outcome") == "pre-dispatch"
            assert not own.calls and not peer.calls
            peer.ready = True
            own.calls.clear()
            peer.calls.clear()
            for status, reason, disconnected in [
                (404, None, False), (503, None, False),
                (503, "v1-renderer-unavailable", False), (503, "v1-unknown", False),
                (503, None, True),
            ]:
                own.ready, own.failure_status, own.reason, own.probe_disconnect = False, status, reason, disconnected
                own.calls.clear()
                response, body = request("/checkout?fallback", "POST", "once")
                assert response.status == 200 and json.loads(body) == ["POST", "/checkout?fallback", "once", "fixture=1"], (status, reason, response.status, body)
                assert own.calls == [("POST", "/checkout?fallback")] and not peer.calls
            own.ready, own.failure_status, own.reason, own.probe_disconnect = True, 503, "v1-db-unavailable", False
            own.probe_delay = 1.2
            own.calls.clear()
            response, body = request("/checkout?deadline", "POST", "once")
            assert response.status == 200 and json.loads(body)[2] == "once"
            assert own.calls == [("POST", "/checkout?deadline")] and not peer.calls
            own.probe_delay = 0
            # Rolling deploy: the only serving origin fails one GET while the
            # peer is drained (pre-dispatch 503). The edge tries the serving
            # origin once more instead of answering the drained peer's 503.
            own.calls.clear()
            peer.calls.clear()
            own.page_failures, peer.page_status, peer.pre_dispatch = 1, 503, True
            response, body = request("/story?peer-drained")
            assert response.status == 200 and response.getheader("X-HA-Upstream") == local_app, (response.status, body)
            assert own.calls == [("GET", "/story?peer-drained")] * 2 and peer.calls == [("GET", "/story?peer-drained")]
            own.capacity_retry_after = "5"
            own.page_failures = 1
            own.calls.clear()
            peer.calls.clear()
            response, body = request("/story?capacity-peer-drained")
            assert response.status == 503 and response.getheader("Retry-After") == "5", (response.status, response.getheaders(), body)
            assert response.getheader("X-HA-Readiness") == "v1-anonymous-render-capacity", response.getheaders()
            assert response.getheader("X-HA-Readiness-Detail") == "renderer-capacity-network", response.getheaders()
            assert response.getheader("X-HA-Request-Outcome") is None, response.getheaders()
            assert own.calls == peer.calls == [("GET", "/story?capacity-peer-drained")]
            own.page_failures = 1
            own.calls.clear()
            peer.calls.clear()
            peer.page_status, peer.pre_dispatch = 200, False
            response, body = request("/story?capacity-peer-ready")
            assert response.status == 200 and response.getheader("X-HA-Upstream") == "peer", (response.status, body)
            assert response.getheader("X-HA-Readiness") is None, response.getheaders()
            assert own.calls == peer.calls == [("GET", "/story?capacity-peer-ready")]
            own.capacity_retry_after = None
            print("PASS: a ready peer serves after a capacity refusal. A drained peer preserves its cause and Retry-After without requiring another render.")
            # A peer that ran the request and failed is not retried locally.
            peer.page_status = 503
            own.calls.clear()
            peer.calls.clear()
            own.page_failures = 1
            response, body = request("/story?peer-failed")
            assert response.status == 503 and own.calls == [("GET", "/story?peer-failed")], (response.status, own.calls)
            peer.page_status = 200
            peer.calls.clear()
            own.page_status = 503
            response, body = request("/story")
            assert response.status == 200 and response.getheader("X-HA-Retry-Status") == "503"
            assert response.getheader("X-HA-Upstream") == "peer" and peer.calls == [("GET", "/story")]
            response, body = request("/checkout", "POST", "do-not-repeat")
            assert response.status == 503 and json.loads(body)[2] == "do-not-repeat"
            assert len(peer.calls) == 1
            lead_failure_path = "/api/en-GLOBAL/analytics/web-vitals"
            response, _ = request(lead_failure_path, "POST", "do-not-repeat")
            assert response.status == 503
            assert response.getheader("X-HA-Lead-Failure") == "lookup:checkout"
            assert own.calls[-1] == ("POST", lead_failure_path) and len(peer.calls) == 1
            own.ready = False
            response, _ = request("/_ha/ready")
            assert response.status == 503 and response.getheader("X-HA-Upstream") == local_app
            own.probe_delay = 1.25
            response, _ = request("/_ha/ready")
            assert response.status == 503, response.getheaders()
            assert response.getheader("X-HA-Readiness") == "v1-readiness-companion-unreachable", response.getheaders()
            assert response.getheader("X-HA-Error-Class") == "upstream-timeout", response.getheaders()
            own.probe_delay = 0
            own.calls.clear()
            response, body = request("/api/en-US/stream", "POST", "never-dispatched", port=origin)
            assert response.status == 503 and response.getheader("X-HA-Request-Outcome") == "pre-dispatch"
            assert response.getheader("X-HA-Readiness") == "v1-db-unavailable" and not own.calls
            assert response.getheader("X-HA-Readiness-Detail") == "db-connect-ETIMEDOUT"
            assert json.loads(body)["errorType"]["errorCode"] == 503
            response, body = request("/checkout", "POST", "new-write")
            assert response.status == 200 and json.loads(body) == ["POST", "/checkout", "new-write", "fixture=1"]
            own.ready = True
            own.page_status = 200
            for attempt in range(25):
                response, _ = request("/wait-for-local")
                if response.getheader("X-HA-Upstream") == local_app:
                    break
                time.sleep(.1)
            assert response.getheader("X-HA-Upstream") == local_app
            forged_edge_id = "55555555-5555-4555-8555-555555555555"
            try:
                response, body = request(
                    "/fixture-incomplete-response",
                    headers={"X-Vibe-Edge-Request-Id": forged_edge_id},
                )
            except http.client.IncompleteRead:
                pass
            else:
                raise AssertionError((response.status, body[:100]))
            assert own.incomplete_edge_id not in (None, forged_edge_id)
            with concurrent.futures.ThreadPoolExecutor() as pool:
                running = pool.submit(request, "/api/en-US/open-stream", "POST", "original")
                assert own.stream_started.wait(timeout=3)
                (work / "s2").touch()
                response, _ = request("/cached-dns")
                assert response.getheader("X-HA-Upstream") == "peer"
                own.calls.clear()
                peer.ready = False
                response, _ = request("/cached-dns-write", "POST", "signed-once")
                assert response.status == 200 and response.getheader("X-HA-Upstream") == "peer"
                assert not own.calls and peer.calls[-1] == ("POST", "/cached-dns-write")
                own.stream_release.set()
                response, body = running.result()
                assert response.status == 200 and body == b"onetwo"
            (work / "s2").rename(work / "drain-finished")
            marker = work / "switchover.pause"
            marker.touch()
            own.calls.clear()
            peer.calls.clear()
            with concurrent.futures.ThreadPoolExecutor() as pool:
                pending = pool.submit(request, "/checkout?id=cut", "POST", "signed-once")
                time.sleep(.3)
                assert not pending.done() and not own.calls and not peer.calls and not warm.calls
                (work / "use-warm").touch()
                (work / "primary-s2").touch()
                ready, _ = request("/_ha/ready")
                assert ready.status == 200 and ready.getheader("X-HA-App-Instance") == address(warm.server_port)
                marker.rename(work / "pause-ended")
                response, body = pending.result()
            assert response.status == 200 and json.loads(body) == ["POST", "/checkout?id=cut", "signed-once", "fixture=1"], (response.status, body, response.getheaders(), own.calls, peer.calls, warm.calls, (work / "caddy.log").read_text()[-4000:])
            assert response.getheader("X-HA-Upstream") == local_app
            assert warm.calls == [("POST", "/checkout?id=cut")] and not own.calls and not peer.calls
            peer.ready = True
            response, _ = request("/from-cached-s1", port=s1_ingress)
            assert response.status == 200 and peer.calls == [("GET", "/from-cached-s1")]
            peer.calls.clear()
            legal_path = "/en-US/story/terms-of-service"
            doc = work / "public" / (legal_path.lstrip("/") + ".html")
            doc.parent.mkdir(parents=True)
            doc.write_bytes(b"<h1>Released fixture</h1>")
            request_headers = {"Accept": "text/html"}
            response, body = request(legal_path, headers=request_headers)
            assert response.status == 200 and json.loads(body)[1] == legal_path
            warm.ready = False
            response, body = request(legal_path, headers=request_headers)
            assert response.status == 200 and response.getheader("X-HA-Read-Only") == "public-document" and body == doc.read_bytes()
            response, _ = request(legal_path, headers={**request_headers, "RSC": "1"})
            assert response.status == 503 and not response.getheader("X-HA-Read-Only")
            warm.ready = True
            warm.calls.clear()
            gate.terminate()
            gate.wait(timeout=3)
            marker.touch()
            asset_path = "/_next/static/chunks/abcd1234.js"
            asset = work / "public" / asset_path.lstrip("/")
            asset.parent.mkdir(parents=True)
            asset_bytes = b"const releaseAsset = 'cached fixture';\n" * 256
            asset.write_bytes(asset_bytes)
            for port in (s1_ingress, ingress):
                for accepted, expected in [("zstd, gzip", "zstd"), ("gzip", "gzip"), ("identity", None)]:
                    response, body = request(asset_path, headers={"Accept-Encoding": accepted}, port=port)
                    assert response.status == 200 and response.getheader("Content-Encoding") == expected
                    assert "immutable" in response.getheader("Cache-Control")
                    assert response.getheader("Access-Control-Allow-Origin") == "*"
                    assert response.getheader("Timing-Allow-Origin") == "*"
                    if expected is None:
                        assert body == asset_bytes
                    else:
                        assert "accept-encoding" in response.getheader("Vary", "").lower()
                        assert 0 < len(body) < len(asset_bytes)
                        if expected == "gzip":
                            assert gzip.decompress(body) == asset_bytes
                        else:
                            assert body.startswith(b"\x28\xb5\x2f\xfd")
            old_release, new_release, unknown_release = ("a" * 40, "b" * 40, "c" * 40)
            for edge, release, content in (
                ("public", old_release, b"old runtime bytes"),
                ("peer-public", new_release, b"new runtime bytes"),
            ):
                released = work / edge / "releases" / release / asset_path.lstrip("/")
                released.parent.mkdir(parents=True, exist_ok=True)
                released.write_bytes(content)
            response, body = request(f"{asset_path}?dpl={old_release}")
            assert response.status == 200 and body == b"old runtime bytes"
            response, body = request(f"{asset_path}?dpl={new_release}")
            assert response.status == 200 and body == b"new runtime bytes"
            response, _ = request(f"{asset_path}?dpl={unknown_release}")
            assert response.status == 404
            response, _ = request(f"{asset_path}?dpl=..%2fprivate")
            assert response.status == 404
            response, _ = request(asset_path, port=peer_ingress, headers={
                "X-HA-Relay": "1", "Proxy-Authorization": "Bearer invalid",
            })
            assert response.status == 403
            # Previous-release App Router, dynamic, locale and font files come
            # from the edge cache, not the origin (which only has its own build).
            for staged, requested in [
                ("chunks/app/[locale]/(auth)/signup/page-30a0cd9e8840ace5.js",
                 "chunks/app/%5Blocale%5D/(auth)/signup/page-30a0cd9e8840ace5.js"),
                ("chunks/app/[locale]/threads/[...path]/page-e007b32e8ceb0f18.js",
                 "chunks/app/%5Blocale%5D/threads/%5B...path%5D/page-e007b32e8ceb0f18.js"),
                ("chunks/108786.e1fe03db148c379e.js",) * 2,
                ("chunks/locales/PnzglcMe8Q45TzoCU5dNW/500920.js",) * 2,
                ("media/inter-cyrillic-wght-normal.491cbc05.woff2",) * 2,
            ]:
                cached = work / "public" / "_next" / "static" / staged
                cached.parent.mkdir(parents=True, exist_ok=True)
                cached.write_bytes(b"previous release")
                own.calls.clear()
                response, body = request("/_next/static/" + requested)
                assert response.status == 200 and body == b"previous release", (requested, response.status, body)
                assert "immutable" in response.getheader("Cache-Control") and not own.calls and not warm.calls
            response, _ = request(asset_path, "POST", "write")
            assert response.status == 503 and not own.calls
            response, _ = request("/payment", "POST", "never-dispatched")
            assert response.status == 503 and response.getheader("Retry-After") == "1"
            assert not warm.calls and not own.calls and not peer.calls
            api_request_id = "00000000-0000-4000-8000-000000000004"
            headers = {"X-Request-Id": api_request_id}
            response, _ = request("/api/en-US/trace", "POST", headers=headers)
            assert response.status == 503
            response, _ = request("/trace", "POST", headers=headers)
            assert response.status == 503
            response, _ = request("/api/en-US/trace", "POST", headers={"X-Request-Id": "invalid-id"})
            assert response.status == 503
            assert not warm.calls and not own.calls and not peer.calls
            peer_drain = work / "s1"
            peer_drain.touch()
            relay = {"X-HA-Relay": "1", "Proxy-Authorization": "Bearer fixture"}
            drained_ws = "00000000-0000-4000-8000-000000000003"
            response, _ = request(
                f"/ws?requestId={drained_ws}", port=peer_ingress,
                headers={**ws_headers, **relay},
            )
            assert response.status == 503
            tagged_relay = {**relay, "X-HA-Admission-Health": "1"}
            response, _ = request("/_ha/admit?fixture=health", port=peer_ingress, headers=tagged_relay)
            assert response.status == 204
            response, _ = request("/_ha/admit?fixture=selection", port=peer_ingress, headers=relay)
            assert response.status == 503
            assert response.getheader("X-HA-Request-Outcome") == "pre-dispatch"
            selection_relay = {**relay, "X-HA-Admission-Selection": "1"}
            response, _ = request("/_ha/admit?fixture=tagged-selection", port=peer_ingress, headers=selection_relay)
            assert response.status == 204
            response, _ = request("/_ha/admit?fixture=tagged-write", "POST", port=peer_ingress, headers=selection_relay)
            assert response.status == 503 and response.getheader("X-HA-Request-Outcome") == "pre-dispatch"
            response, _ = request("/payment?fixture=other-path", port=peer_ingress, headers=tagged_relay)
            assert response.status == 503
            response, _ = request("/_ha/admit?fixture=forged", port=peer_ingress, headers={
                **tagged_relay, "Proxy-Authorization": "Bearer invalid",
            })
            assert response.status == 403
            peer_drain.rename(work / "peer-drain-finished")
            warm.ready = False
            response, _ = request("/_ha/admit?fixture=readiness-failed", port=peer_ingress, headers=tagged_relay)
            assert response.status == 503
            assert response.getheader("X-HA-Readiness") == "v1-db-unavailable"
            response, _ = request("/_ha/admit?fixture=selection-failed", port=peer_ingress, headers=selection_relay)
            assert response.status == 503
            assert response.getheader("X-HA-Readiness") == "v1-db-unavailable"
            warm.ready = True
            response, _ = request("/_ha/admit?fixture=readiness-recovered", port=peer_ingress, headers=tagged_relay)
            assert response.status == 200
            def h2_connect():
                ctx = ssl.create_default_context()
                ctx.check_hostname = False
                ctx.verify_mode = ssl.CERT_NONE
                ctx.set_alpn_protocols(["h2"])
                raw = socket.create_connection(("127.0.0.1", h2_ingress), timeout=3)
                raw.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
                tls = ctx.wrap_socket(raw, server_hostname="localhost")
                assert tls.selected_alpn_protocol() == "h2"
                tls.sendall(b"PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n")
                tls.sendall(b"\x00\x00\x00\x04\x00\x00\x00\x00\x00")
                tls.settimeout(0.2)
                try:
                    tls.recv(4096)
                except OSError:
                    pass
                tls.sendall(b"\x00\x00\x00\x04\x01\x00\x00\x00\x00")
                return raw, tls

            def hpack_lit(name, value):
                nb, vb = name.encode(), value.encode()
                return bytes([0x00, len(nb)]) + nb + bytes([len(vb)]) + vb

            def send_h2_post(tls, sid, path, content_length):
                hpack = (
                    b"\x83\x87"
                    + hpack_lit(":path", path)
                    + hpack_lit(":authority", "localhost")
                    + hpack_lit("content-length", str(content_length))
                    + hpack_lit("content-type", "application/json")
                )
                tls.sendall(struct.pack("!I", len(hpack))[1:] + bytes([0x01, 0x04]) + struct.pack("!I", sid) + hpack)

            # Abrupt HTTP/2 client disconnect with pending request bodies must
            # not be reported as 502/503 edge failures (reclassified to 499).
            raw, tls = h2_connect()
            for idx in range(12):
                send_h2_post(tls, 1 + idx * 2, "/api/en-US/stalled-body", 1029)
            time.sleep(0.25)
            tls.close()
            raw.close()
            time.sleep(0.25)

            # A real upstream TCP reset mid-upload must still return 503 with
            # edge_error_status 502.
            raw, tls = h2_connect()
            send_h2_post(tls, 1, "/api/en-US/upstream-rst", 1048576)
            chunk = b"y" * 16384
            for _ in range(10):
                try:
                    tls.sendall(struct.pack("!I", len(chunk))[1:] + bytes([0x00, 0x00]) + struct.pack("!I", 1) + chunk)
                    time.sleep(0.02)
                except OSError:
                    break
            tls.settimeout(0.5)
            try:
                tls.recv(4096)
            except OSError:
                pass
            tls.close()
            raw.close()
            time.sleep(0.25)

            events = list(map(json.loads, (work / "caddy.log").read_text().splitlines()))
            access = [
                event for event in events
                if event.get("logger", "").startswith("http.log.access")
            ]
            incomplete = [
                event for event in events
                if event.get("msg") == "aborting with incomplete response"
                and event.get("request", {}).get("uri") == "/fixture-incomplete-response"
            ]
            assert len(incomplete) == 2, incomplete
            trace_ids = {
                tuple(event["request"]["headers"].get("X-Vibe-Edge-Request-Id", []))
                for event in incomplete
            }
            assert len(trace_ids) == 1, trace_ids
            ((ingress_id,),) = trace_ids
            assert ingress_id == own.incomplete_edge_id and len(ingress_id) == 36
            peer_asset_receipts = [
                event for event in access
                if event.get("request", {}).get("uri") == f"{asset_path}?dpl={new_release}"
                and "edge_ingress_request_id" in event
            ]
            assert len(peer_asset_receipts) == 2, peer_asset_receipts
            assert len({event["edge_ingress_request_id"] for event in peer_asset_receipts}) == 1, peer_asset_receipts
            websocket_access = {
                event["ws_request_id"]: event
                for event in access
                if event["logger"] == "http.log.access.unbottled_websocket"
            }
            assert {
                request_id: (event["status"], event["level"], event["edge_phase"])
                for request_id, event in websocket_access.items()
            } == {
                upgraded_ws: (101, "info", "local-first-selection"),
                rejected_ws: (401, "info", "local-first-selection"),
                drained_ws: (503, "error", "drained-peer-admission"),
            }, websocket_access
            for event in websocket_access.values():
                assert not {"request", "resp_headers", "user_id", "upstream"} & event.keys(), event
                assert "fixture-only" not in json.dumps(event), event
                assert event["ws_http_protocol"] == "HTTP/1.1", event
                assert 0 < int(event["ws_transport_peer_port"]) <= 65535, event
                assert "ws_connect" not in event, event
            api_access = [
                (event["api_request_id"], event["status"], event["level"])
                for event in access
                if "api_request_id" in event and event["logger"] == "http.log.access.unbottled_failures"
            ]
            assert api_access == [(api_request_id, 503, "error")], api_access
            assert any(
                event.get("status") == 503
                and event.get("request", {}).get("uri") == lead_failure_path
                and event.get("upstream_lead_failure") == "lookup:checkout"
                for event in access
            ), access
            # Every traced API write also lands in its own redacted log, so a
            # write that lost its response still leaves edge evidence.
            api_writes = [
                event for event in access
                if event["logger"] == "http.log.access.unbottled_api_write"
            ]
            assert [
                (event.get("api_request_id"), event["status"], event.get("api_method"), event.get("api_path"))
                for event in api_writes
            ] == [(api_request_id, 503, "POST", "/api/en-US/trace")], api_writes
            for event in api_writes:
                assert not {"request", "resp_headers", "user_id", "upstream"} & event.keys(), event
                assert "bytes_read" in event and "duration" in event, event
            evidence = [
                (event.get("status"), event.get("edge_phase"),
                 event.get("edge_first_failure_status"), event.get("edge_replayed"),
                 event.get("edge_error_status"), event.get("upstream_readiness"))
                for event in access
            ]
            assert any(
                event.get("status") == 200 and event.get("edge_phase") == "local-first-selection"
                and str(event.get("edge_first_failure_status")) == "503"
                and event.get("edge_replayed") in (True, "true")
                for event in access
            ), evidence
            assert any(
                event.get("status") == 503 and event.get("edge_phase") == "local-first-selection"
                and str(event.get("edge_first_failure_status")) == "503"
                and event.get("edge_replayed") not in (True, "true")
                for event in access
            ), evidence
            assert any(
                event.get("status") == 503 and event.get("edge_phase") == "readiness"
                and event.get("upstream_readiness") == "v1-db-unavailable"
                and event.get("upstream_readiness_detail") == "db-connect-ETIMEDOUT"
                for event in access
            ), evidence
            assert any(
                event.get("status") == 503 and event.get("edge_phase") == "readiness"
                and event.get("upstream_readiness") == "v1-readiness-companion-unreachable"
                and event.get("upstream_error_class") == "upstream-timeout"
                for event in access
            ), evidence
            assert any(
                event.get("status") == 503
                and event.get("request", {}).get("uri") == "/story?capacity-peer-drained"
                and event.get("upstream_readiness") == "v1-anonymous-render-capacity"
                and event.get("upstream_readiness_detail") == "renderer-capacity-network"
                for event in access
            ), evidence
            assert any(
                event.get("status") == 503 and str(event.get("edge_error_status")) == "502"
                for event in access
            ), evidence
            classified = {
                event["request"]["uri"]: event.get("surface")
                for event in access
                if "?fixture=" in event.get("request", {}).get("uri", "")
            }
            assert classified == {
                "/_ha/admit?fixture=health": "ha-admission-health",
                "/_ha/admit?fixture=selection": None,
                "/_ha/admit?fixture=tagged-selection": None,
                "/_ha/admit?fixture=tagged-write": None,
                "/_ha/admit?fixture=selection-failed": None,
                "/payment?fixture=other-path": None,
                "/_ha/admit?fixture=forged": None,
                "/_ha/admit?fixture=readiness-failed": "ha-admission-health",
                "/_ha/admit?fixture=readiness-recovered": "ha-admission-health",
            }, classified
            stalled_body_events = [
                (event.get("status"), event.get("level"), event.get("edge_error_status"))
                for event in access
                if event.get("request", {}).get("uri") == "/api/en-US/stalled-body"
            ]
            assert len(stalled_body_events) == 12, stalled_body_events
            assert all(status in (0, 499) and level != "error" for status, level, _ in stalled_body_events), stalled_body_events
            stalled_classes = {
                event.get("edge_error_class")
                for event in access
                if event.get("request", {}).get("uri") == "/api/en-US/stalled-body"
                and event.get("status") == 499
            }
            assert stalled_classes <= {"client-body-aborted"}, stalled_classes
            upstream_rst_events = [
                (event.get("status"), event.get("level"), str(event.get("edge_error_status")),
                 event.get("edge_error_class"), event.get("edge_error_elapsed_ms"))
                for event in access
                if event.get("request", {}).get("uri") == "/api/en-US/upstream-rst"
            ]
            # The origin break is named without raw error text (prod d3586283:
            # a 502 answered as 503 left no cause in the log).
            assert any(
                status == 503 and level == "error" and err_status == "502"
                and err_class in ("upstream-body-write", "upstream-connection-break")
                and isinstance(elapsed, (int, float))
                for status, level, err_status, err_class, elapsed in upstream_rst_events
            ), upstream_rst_events
            assert all("tcp" not in json.dumps(event) for event in access if "edge_error_class" in event), [
                event for event in access if "edge_error_class" in event
            ]
            print("PASS: client mid-body disconnects return 499 instead of 502/503 while upstream resets mid-upload remain 503; both carry an error class and elapsed time.")
            print("PASS: traced API writes are kept in a redacted write log next to the 5xx failure log.")
            print("PASS: paused POST waits across the origin switch and reaches the warm instance exactly once; readiness bypasses the pause; a missing gate returns retryable 503.")
            print("PASS: S1 forwards to the selected S2, released public document and immutable asset remain readable; RSC and writes keep admission.")
            print("PASS: original POST body, cookie and URI; local 503 GET replay; ambiguous POST delivered once; pre-dispatch 503 is JSON; drained ingress sends writes only to the peer.")
            print("PASS: a stream admitted before the drain finishes while new requests use the peer.")
            print("PASS: a failed GET whose replay hits a drained peer is retried once on the serving origin; a relayed request is admitted under CPU steal.")
            print("PASS: identical asset URLs resolve by release; cache misses fetch from the authenticated peer and an unknown release ends with a 404.")
            print("PASS: only a tagged admission GET from the authenticated peer is marked as a scheduled health check.")
            print("PASS: completed and rejected WebSocket upgrades log a validated ID with request, response and upstream addresses redacted.")
        finally:
            rst_stop.set()
            rst_srv.close()
            hang_srv.close()
            for conn in hang_conns:
                try:
                    conn.close()
                except OSError:
                    pass
            gate.terminate()
            gate.wait(timeout=3)
            process.terminate()
            process.wait(timeout=5)
            own.server_close()
            peer.server_close()
            warm.server_close()


with tempfile.TemporaryDirectory(dir=Path.home() / ".cache") as tmp:
    run(sys.argv[1], Path(tmp))
