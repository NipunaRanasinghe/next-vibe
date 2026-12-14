#!/usr/bin/env python3
from contextlib import closing
import fcntl
import importlib.util
import io
import gzip
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import MagicMock, patch


def load(name):
    spec = importlib.util.spec_from_file_location(
        name, Path(__file__).with_name(name + ".py")
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


edge = load("edge-503-report")
host = load("host-evidence")


class Evidence(unittest.TestCase):
    def test_rollout_503_reports_capture_bounded_lead_failures_without_new_groups(self):
        response = {
            "logger": edge.FAILURE_LOGGER,
            "ts": 1765639800,
            "edge": "s1",
            "edge_phase": "peer-relay",
            "status": 503,
        }
        events = [
            {**response, "edge_path": "/en-GLOBAL/help", "upstream_lead_failure": "lookup:checkout"},
            {**response, "edge_path": "/en-GLOBAL/threads/incognito/new", "upstream_lead_failure": "geo:driver"},
            {**response, "edge_path": "/en-GLOBAL/threads/private-instance-data", "upstream_lead_failure": "private-data"},
        ]
        proc = MagicMock(returncode=0, stdout="\n".join(map(json.dumps, events)), stderr="")
        with tempfile.TemporaryDirectory() as tmp, patch.object(edge.subprocess, "run", return_value=proc):
            reports, _, _, _ = edge.collect(
                {"node": "s1", "caddy": "fixture", "zone_dir": tmp, "drain_dir": tmp},
                "2026-01-03T08:00:00Z",
            )
        self.assertEqual(len(reports), 1)
        self.assertEqual(reports[0]["level"], "error")
        metadata = reports[0]["metadata"][0]
        self.assertEqual(metadata["occurrences"], 3)
        self.assertEqual(
            metadata["hostRuntimeReceipt"],
            {
                "leadFailurePhases": ["geo:driver", "lookup:checkout"],
                "handoffRoutes": ["help", "incognito-chat"],
            },
        )

    def test_exports_failure_lines_across_deploys_without_repeating_live_evidence(self):
        day = "2026-01-03"
        line = f"{day}T08:00:00Z ERROR original"
        recovered = f"{day}T09:00:00Z WARN recovered"
        with tempfile.TemporaryDirectory() as tmp, closing(
            sqlite3.connect(":memory:")
        ) as db:
            archive = Path(tmp, "logs")
            archive.mkdir()
            db.execute("CREATE TABLE lines(day TEXT,source TEXT,line TEXT)")
            db.execute("INSERT INTO lines VALUES(?,?,?)", (day, "app", line))
            with gzip.open(archive / "app-20260104-010000.log.gz", "wt") as file:
                print(
                    line,
                    recovered,
                    f"{day}T09:00:01Z INFO healthy",
                    "2026-01-04T00:00:00Z ERROR next day",
                    sep="\n",
                    file=file,
                )
            self.assertEqual(
                list(
                    host.export_rotated(
                        db, {"HA_APP_CONTAINER": "app", "HA_APP_DIR": tmp}, day
                    )
                ),
                [{"source": "app", "line": recovered}],
            )

    def test_delivery_on_peer_when_local_is_down(self):
        calls = []

        def req(cfg, peer, path, *args):
            calls.append(peer)
            return (200 if peer else 503), {}

        with patch.object(edge, "request", req):
            self.assertTrue(
                edge.deliver(
                    {"domain": "example.test", "peer": "192.0.2.1"},
                    {},
                    {"local": "cookie", "peer": "cookie"},
                    set(),
                )
            )
        self.assertEqual(calls, [False, True])

    def test_overflow_survives_restart_and_alerts_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "queue.db"
            cfg = {"node": "s1", "mailer": "/bin/true"}
            with closing(sqlite3.connect(path)) as db, db:
                edge.spool(db)
                edge.store_reports(db, [{"occurrence": i} for i in range(203)])
            with closing(sqlite3.connect(path)) as db, db, patch.object(
                edge, "deliver", return_value=False
            ), patch.object(edge.subprocess, "run") as alert:
                alert.return_value.returncode = 0
                self.assertEqual(edge.drain(db, cfg), (0, 203))
                self.assertEqual(edge.drain(db, cfg), (0, 203))
                self.assertEqual(alert.call_count, 1)
            sent = []
            with closing(sqlite3.connect(path)) as db, db, patch.object(
                edge,
                "deliver",
                side_effect=lambda c, r, *a: sent.append(r["occurrence"]) or True,
            ):
                self.assertEqual(edge.drain(db, cfg), (200, 3))
                self.assertEqual(edge.drain(db, cfg), (3, 0))
            self.assertEqual(sent, list(range(203)))

    def test_postgres_receipts_distinguish_operator_queries_from_backend_timeouts(self):
        domain = "example.test"
        manual = (
            "2026-12-13 13:06:07.000 UTC [415] account@db/[local] app=psql "
            "ERROR: could not identify an ordering operator for type json"
        )
        self.assertEqual(
            host.runtime_diagnostic_receipt("postgres", manual, domain),
            (
                "error",
                "PostgreSQL ERROR: other diagnostic",
                {
                    "postgresApplication": "psql",
                    "postgresDiagnostic": "ordering-operator-missing",
                },
                None,
            ),
        )
        backed = (
            "2026-12-13 13:06:07.000 UTC [416] account@db/[local] app=vibe-app-guest "
            "ERROR: 57014: canceling statement due to statement timeout"
        )
        self.assertEqual(
            host.runtime_diagnostic_receipt("postgres", backed, domain),
            (
                "error",
                "PostgreSQL ERROR: statement canceled",
                {
                    "postgresApplication": "vibe-app-guest",
                    "postgresSqlstate": "57014",
                    "postgresDiagnostic": "statement-timeout",
                },
                None,
            ),
        )
        private_app = backed.replace("vibe-app-guest", "visitor private name")
        self.assertEqual(
            host.runtime_diagnostic_receipt("postgres", private_app, domain)[2][
                "postgresApplication"
            ],
            "other",
        )

    def test_postgres_log_prefix_records_sqlstate_without_verbose_logging(self):
        examples = (
            ("42703", "column private_column does not exist", "undefined column"),
            ("25P02", "current transaction is aborted", "aborted transaction"),
        )
        for state, error, expected in examples:
            with self.subTest(state=state):
                line = (
                    f"2026-12-13 13:06:07.000 UTC [416] sqlstate={state} "
                    f"account@db/[local] app=psql ERROR: {error}"
                )
                self.assertEqual(
                    host.runtime_diagnostic_receipt("postgres", line, "example.test"),
                    (
                        "error",
                        f"PostgreSQL ERROR: {expected}",
                        {"postgresApplication": "psql", "postgresSqlstate": state},
                        None,
                    ),
                )

    def test_generic_node_warning_receipts_keep_a_bounded_runtime_code(self):
        domain = "example.test"
        sdk = "[05:04:58.912] (node:12) [AISDK_UNSUPPORTED_OPTIONS] Warning: private"
        self.assertEqual(
            host.runtime_diagnostic_receipt("app", sdk, domain),
            (
                "warn",
                "Node runtime warning",
                {
                    "nodeWarningCode": "AISDK_UNSUPPORTED_OPTIONS",
                    "nodeWarningKind": "Warning",
                },
                None,
            ),
        )
        unrecognized = "(node:12) [PRIVATE] UnrecognizedWarning: sensitive"
        self.assertEqual(
            host.runtime_diagnostic_receipt("app", unrecognized, domain),
            (
                "warn",
                "Node runtime warning",
                {"nodeWarningKind": "other"},
                None,
            ),
        )

    def test_container_diagnostics_keep_severity_and_only_send_bounded_labels(self):
        domain = "example.test"
        pg = "2026-12-11 13:58:46.001 UTC [415] account@db/[local] app=psql ERROR:  column private_field does not exist"
        self.assertEqual(
            host.runtime_diagnostic("postgres", pg, domain),
            ("error", "PostgreSQL ERROR: undefined column"),
        )
        self.assertIsNone(
            host.runtime_diagnostic(
                "postgres", "[415] STATEMENT: SELECT 'ERROR: private'", domain
            )
        )
        self.assertIsNone(
            host.runtime_diagnostic(
                "app", "[AI Stream] Provider emitted error part", domain
            )
        )
        node = "[05:04:58.912] (node:12) [AISDK_DEP_IMAGE_CONTENT_PART] DeprecationWarning: private"
        self.assertEqual(host.runtime_diagnostic("app", node, domain)[0], "warn")
        self.assertEqual(
            host.runtime_diagnostic(
                "app", "⚠️ Docker unavailable (continuing without managed DB)", domain
            )[0],
            "warn",
        )
        warning = {
            "level": "warn",
            "msg": "aborting with incomplete response",
            "request": {"host": domain},
            "error": "broken pipe at private",
        }
        self.assertEqual(
            host.runtime_diagnostic("caddy", json.dumps(warning), domain),
            ("warn", "Caddy incomplete response (broken pipe)"),
        )
        warning["request"]["host"] = "elsewhere.example"
        self.assertIsNone(host.runtime_diagnostic("caddy", json.dumps(warning), domain))
        alt_svc = {
            "level": "error",
            "logger": "http.log",
            "msg": "setting HTTP/3 Alt-Svc header",
            "error": "no port could be advertised for private-server",
        }
        self.assertEqual(
            host.runtime_diagnostic_receipt("caddy", json.dumps(alt_svc), domain),
            (
                "error",
                "Caddy HTTP/3 Alt-Svc header",
                {"altSvcCause": "no-advertised-port"},
                None,
            ),
        )
        invalid = "Error: The Server Reference ID did not match the expected format. Received private."
        self.assertEqual(
            host.runtime_diagnostic("app", invalid, domain),
            ("error", "App renderer rejected an invalid server reference"),
        )
        ocsp = {"level": "warn", "msg": "stapling OCSP", "identifiers": ["other.test"]}
        self.assertIsNone(host.runtime_diagnostic("caddy", json.dumps(ocsp), domain))
        ocsp["identifiers"].append("edge.example.test")
        self.assertEqual(
            host.runtime_diagnostic("caddy", json.dumps(ocsp), domain),
            ("warn", "Caddy OCSP stapling"),
        )
        access = {
            "level": "error",
            "logger": edge.FAILURE_LOGGER,
            "msg": "handled request",
            "status": 503,
            "edge_phase": "peer-relay",
        }
        self.assertIsNone(host.runtime_diagnostic("caddy", json.dumps(access), domain))
        access.update(edge_phase="readiness", edge_path="/_ha/admit")
        self.assertEqual(
            host.runtime_diagnostic("caddy", json.dumps(access), domain),
            ("error", "Caddy admission returned HTTP 503"),
        )
        access["logger"] = "http.log.access.writes"
        self.assertIsNone(host.runtime_diagnostic("caddy", json.dumps(access), domain))

    def test_tls_renewal_diagnostics_filter_other_domains_and_label_own_domain(self):
        domain = "example.test"
        other_retry = {
            "level": "error",
            "logger": "tls.renew",
            "msg": "will retry",
            "error": "[other.example] Renew: [other.example] creating new order: HTTP 503",
        }
        other_job = {
            "level": "error",
            "logger": "tls",
            "msg": "job failed",
            "error": "www.other.example: renewing certificate: context canceled (order=https://ca.example/order/secret)",
        }
        self.assertIsNone(host.runtime_diagnostic("caddy", json.dumps(other_retry), domain))
        self.assertIsNone(host.runtime_diagnostic("caddy", json.dumps(other_job), domain))

        own_retry = {
            "level": "error",
            "logger": "tls.renew",
            "msg": "will retry",
            "error": "[example.test] Renew: [example.test] creating new order: HTTP 503",
        }
        own_job = {
            "level": "error",
            "logger": "tls",
            "msg": "job failed",
            "error": "s2.example.test: renewing certificate: context canceled (order=https://ca.example/order/secret)",
        }
        http_retry = {
            "level": "warn",
            "msg": "HTTP request failed; retrying",
            "url": "https://acme-v02.api.letsencrypt.org/acme/authz-v3/secret?token=secret",
            "error": "context canceled",
        }
        self.assertEqual(
            host.runtime_diagnostic_receipt("caddy", json.dumps(own_retry), domain),
            ("error", "Caddy runtime diagnostic", {"caddyCause": "certificate-renewal-retrying"}, None),
        )
        self.assertEqual(
            host.runtime_diagnostic_receipt("caddy", json.dumps(own_job), domain),
            ("error", "Caddy runtime diagnostic", {"caddyCause": "certificate-job-failed"}, None),
        )
        self.assertEqual(
            host.runtime_diagnostic_receipt("caddy", json.dumps(http_retry), domain),
            (
                "warn",
                "Caddy runtime diagnostic",
                {
                    "caddyCause": "http-client-retrying",
                    "acmeIssuer": "letsencrypt",
                    "acmePhase": "authorization",
                    "httpRetryFailure": "canceled",
                },
                None,
            ),
        )
        http_retry["url"] = "https://acme-v02.api.letsencrypt.org@ca.example/authz/secret"
        http_retry["error"] = "performing request: dial tcp: lookup ca.example: no such host"
        self.assertEqual(
            host.runtime_diagnostic_receipt("caddy", json.dumps(http_retry), domain),
            (
                "warn",
                "Caddy runtime diagnostic",
                {"caddyCause": "http-client-retrying", "httpRetryFailure": "dns"},
                None,
            ),
        )

    def test_listener_warning_reports_port_and_generated_server_label(self):
        only_http = {
            "level": "warn",
            "msg": "server is listening only on the HTTP port, so no automatic HTTPS will be applied to this server",
            "server_name": "srv12",
            "http_port": 80,
        }
        skipped_http3 = {
            "level": "warn",
            "msg": "HTTP/3 skipped because it requires TLS",
            "addr": "203.0.113.25:19381",
        }
        self.assertEqual(
            host.runtime_diagnostic_receipt("caddy", json.dumps(only_http), "example.test"),
            ("warn", "Caddy HTTP-only listener", {"listenerPort": "80", "listenerServer": "srv12"}, None),
        )
        self.assertEqual(
            host.runtime_diagnostic_receipt("caddy", json.dumps(skipped_http3), "example.test"),
            ("warn", "Caddy HTTP/3 listener configuration", {"listenerPort": "19381"}, None),
        )

    def test_drained_scheduled_admission_health_keeps_error_severity_and_receipts(self):
        domain = "example.test"
        drained_health = {
            "level": "error",
            "logger": edge.FAILURE_LOGGER,
            "msg": "handled request",
            "status": 503,
            "edge_phase": "drained-peer-admission",
            "edge_path": "/_ha/admit",
            "surface": "ha-admission-health",
            "upstream": None,
            "upstream_readiness": "",
            "edge_request_id": "11111111-1111-4111-8111-111111111111",
        }
        # Only scheduled health checks against an active drain marker stay out of reports.
        self.assertEqual(
            host.runtime_diagnostic("caddy", json.dumps(drained_health), domain),
            ("error", "Caddy admission returned HTTP 503"),
        )

        # Real admission/drain/readiness/500 failures MUST stay error and retain bounded receipts.
        drained_selection = {**drained_health, "surface": None}
        self.assertEqual(
            host.runtime_diagnostic("caddy", json.dumps(drained_selection), domain),
            ("error", "Caddy admission returned HTTP 503"),
        )
        drained_user = {**drained_health, "surface": "api", "edge_path": "/api/en-US/chat"}
        self.assertEqual(
            host.runtime_diagnostic("caddy", json.dumps(drained_user), domain),
            ("error", "Caddy health or drain check returned HTTP 503"),
        )
        undrained_health_fail = {
            **drained_health,
            "edge_phase": "peer-relay",
            "upstream": "127.0.0.1",
            "upstream_readiness": "v1-db-unavailable",
            "upstream_readiness_detail": "db-query-ECONNRESET",
        }
        self.assertEqual(
            host.runtime_diagnostic("caddy", json.dumps(undrained_health_fail), domain),
            ("error", "Caddy admission returned HTTP 503"),
        )
        receipt = host.runtime_diagnostic_receipt("caddy", json.dumps(undrained_health_fail), domain)
        self.assertEqual(receipt[2]["upstreamReadinessDetail"], "db-query-ECONNRESET")
        undrained_health_fail["upstream_readiness_detail"] = "db query for secret"
        receipt = host.runtime_diagnostic_receipt("caddy", json.dumps(undrained_health_fail), domain)
        self.assertNotIn("upstreamReadinessDetail", receipt[2])

        readiness_steal = {
            "level": "error",
            "logger": edge.FAILURE_LOGGER,
            "msg": "handled request",
            "status": 503,
            "edge_phase": "readiness",
            "edge_path": "/_ha/ready",
            "upstream_readiness": "v1-renderer-cpu-steal",
            "upstream_readiness_detail": "renderer-deadline-cpu-steal-63pct-850ms",
            "edge_request_id": "22222222-2222-4222-8222-222222222222",
        }
        readiness_stall = {
            **readiness_steal,
            "upstream_readiness": "v1-renderer-unavailable",
            "upstream_readiness_detail": "renderer-deadline-cpu-steal-163pct-850ms",
            "edge_request_id": "33333333-3333-4333-8333-333333333333",
        }
        app_500 = {
            "level": "error",
            "logger": edge.FAILURE_LOGGER,
            "msg": "handled request",
            "status": 500,
            "edge_phase": "local-first-selection",
            "surface": "api",
            "edge_path": "/api/en-US/vibe/agent/text-to-speech?secret=1",
            "edge_request_id": "44444444-4444-4444-8444-444444444444",
        }
        proc = MagicMock()
        proc.stderr = io.StringIO(
            f"2026-12-13T02:09:24Z {json.dumps(drained_health)}\n"
            f"2026-12-13T02:09:26Z {json.dumps(drained_health)}\n"
            f"2026-12-13T02:00:06Z {json.dumps(readiness_steal)}\n"
            f"2026-12-13T00:44:02Z {json.dumps(readiness_stall)}\n"
            f"2026-12-13T00:03:54Z {json.dumps(app_500)}\n"
        )
        proc.stdout = io.StringIO()
        proc.wait.return_value = 0
        with closing(sqlite3.connect(":memory:")) as db, patch.object(
            host.subprocess, "Popen", return_value=proc
        ):
            edge.spool(db)
            db.execute("CREATE TABLE lines(day,source,line)")
            host.collect_logs(
                db, "caddy", 1, 2, "caddy", {"node": "s2", "domain": domain}
            )
            reports = [
                json.loads(row[0])
                for row in db.execute("SELECT payload FROM reports ORDER BY id").fetchall()
            ]
        self.assertEqual(len(reports), 4)
        by_path_readiness = {
            (r["message"], r["metadata"][0]["hostRuntimeReceipt"].get("upstreamReadiness")): r
            for r in reports
        }
        steal_meta = by_path_readiness[
            ("Caddy health or drain check returned HTTP 503", "v1-renderer-cpu-steal")
        ]["metadata"][0]
        self.assertEqual(steal_meta["hostRuntimeReceipt"]["edgePhase"], "readiness")
        self.assertEqual(steal_meta["hostRuntimeReceipt"]["edgePath"], "/_ha/ready")
        self.assertEqual(steal_meta["hostRuntimeReceipt"]["upstreamReadinessDetail"], "renderer-deadline-cpu-steal-63pct-850ms")
        self.assertEqual(
            steal_meta["edgeRequestIds"], "22222222-2222-4222-8222-222222222222"
        )
        stall_meta = by_path_readiness[
            ("Caddy health or drain check returned HTTP 503", "v1-renderer-unavailable")
        ]["metadata"][0]
        self.assertNotIn("upstreamReadinessDetail", stall_meta["hostRuntimeReceipt"])
        self.assertEqual(
            stall_meta["edgeRequestIds"], "33333333-3333-4333-8333-333333333333"
        )
        app_meta = by_path_readiness[("Caddy request returned HTTP 500", None)][
            "metadata"
        ][0]
        self.assertEqual(app_meta["hostRuntimeReceipt"]["edgePath"], "/api/en-US/vibe/agent/text-to-speech")
        self.assertEqual(app_meta["hostRuntimeReceipt"]["surface"], "api")
        self.assertEqual(
            app_meta["edgeRequestIds"], "44444444-4444-4444-8444-444444444444"
        )
        self.assertNotIn("secret", json.dumps(reports))
        drained_report = by_path_readiness[("Caddy admission returned HTTP 503", None)]
        self.assertEqual(drained_report["level"], "error")
        self.assertEqual(drained_report["metadata"][0]["occurrences"], 2)
        self.assertEqual(drained_report["metadata"][0]["hostRuntimeReceipt"]["edgePhase"], "drained-peer-admission")
        self.assertIsNone(host.sanitize_edge_path("/api/en-US/contacts/private-name"))
        self.assertIsNone(host.sanitize_edge_path("/en-US/threads/private/shortslug"))

    def test_incomplete_response_retains_warn_severity_and_bounded_hop_attribution(self):
        domain = "example.test"
        wav_client = {
            "level": "warn",
            "logger": "http.handlers.reverse_proxy",
            "msg": "aborting with incomplete response",
            "upstream": "127.0.0.1:19382",
            "error": "writing: http2: stream closed",
            "request": {
                "remote_ip": "198.51.100.25",
                "proto": "HTTP/2.0",
                "method": "GET",
                "host": domain,
                "uri": "/api/en-GLOBAL/vibe/agent/chat/threads/files/private-thread/private.wav?token=secret",
                "headers": {
                    "Range": ["bytes=0-"],
                    "Sec-Fetch-Dest": ["audio"],
                    "Cookie": ["session=secret"],
                },
            },
        }
        loopback_echo = {
            "level": "warn",
            "logger": "http.handlers.reverse_proxy",
            "msg": "aborting with incomplete response",
            "upstream": "203.0.113.10:443",
            "error": "writing: write tcp 127.0.0.1:19382->127.0.0.1:40000: write: broken pipe",
            "request": {
                "remote_ip": "127.0.0.1",
                "proto": "HTTP/1.1",
                "method": "GET",
                "host": domain,
                "uri": "/api/en-GLOBAL/vibe/agent/chat/threads/files/private-thread/private.wav",
                "headers": {"Range": ["bytes=0-"], "X-Ha-Relay": ["1"]},
            },
        }
        admit_cancel = {
            "level": "warn",
            "logger": "http.handlers.reverse_proxy",
            "msg": "aborting with incomplete response",
            "upstream": "203.0.113.10:443",
            "error": "reading: context canceled",
            "request": {
                "remote_ip": "127.0.0.1",
                "proto": "HTTP/1.1",
                "method": "GET",
                "host": domain,
                "uri": "/_ha/admit",
                "headers": {"X-Ha-Relay": ["1"]},
            },
        }
        receipt = host.runtime_diagnostic_receipt("caddy", json.dumps(wav_client), domain)
        self.assertEqual(
            receipt,
            (
                "warn",
                "Caddy incomplete response (stream closed)",
                {
                    "responsePhase": "writing",
                    "targetClass": "peer-loopback",
                    "httpProtocol": "HTTP/2.0",
                    "edgeHop": "public-edge",
                    "requestClass": "media-range",
                },
                None,
            ),
        )
        loop_receipt = host.runtime_diagnostic_receipt("caddy", json.dumps(loopback_echo), domain)
        self.assertEqual(
            loop_receipt,
            (
                "warn",
                "Caddy incomplete response (broken pipe)",
                {
                    "responsePhase": "writing",
                    "targetClass": "peer-edge",
                    "httpProtocol": "HTTP/1.1",
                    "edgeHop": "internal-loopback",
                    "requestClass": "media-range",
                },
                None,
            ),
        )
        admit_receipt = host.runtime_diagnostic_receipt("caddy", json.dumps(admit_cancel), domain)
        self.assertEqual(
            admit_receipt,
            (
                "warn",
                "Caddy incomplete response (context canceled)",
                {
                    "responsePhase": "reading",
                    "targetClass": "peer-edge",
                    "httpProtocol": "HTTP/1.1",
                    "edgeHop": "internal-loopback",
                    "requestClass": "admission-probe",
                },
                None,
            ),
        )
        serialized = json.dumps([receipt, loop_receipt, admit_receipt])
        for private in ("198.51.100.25", "203.0.113.10", "private-thread", "secret"):
            self.assertNotIn(private, serialized)

        edge_id = "55555555-5555-4555-8555-555555555555"
        request = wav_client["request"]
        request["uri"] = "/en-US/threads/private/private-thread"
        request["headers"] = {"Rsc": ["1"], "X-Vibe-Edge-Request-Id": [edge_id]}
        receipt = host.runtime_diagnostic_receipt("caddy", json.dumps(wav_client), domain)
        self.assertEqual(receipt[2]["requestClass"], "rsc-navigation")
        self.assertEqual(receipt[2]["pageSection"], "chat")
        self.assertNotIn("private-thread", json.dumps(receipt))
        self.assertEqual(receipt[3], edge_id)
        request["headers"]["Next-Router-Segment-Prefetch"] = ["/_tree"]
        request["headers"]["X-Vibe-Edge-Request-Id"] = [edge_id + "\n"]
        receipt = host.runtime_diagnostic_receipt("caddy", json.dumps(wav_client), domain)
        self.assertEqual(receipt[2]["requestClass"], "rsc-prefetch")
        self.assertIsNone(receipt[3])
        request["uri"] = "/en-US/private-section/identifier?token=secret"
        receipt = host.runtime_diagnostic_receipt("caddy", json.dumps(wav_client), domain)
        self.assertEqual(receipt[2]["pageSection"], "other")
        for private in ("private-section", "identifier", "secret"):
            self.assertNotIn(private, json.dumps(receipt))

        client_disconnected = {
            **wav_client,
            "error": "writing: client disconnected",
            "request": {
                "remote_ip": "198.51.100.25",
                "proto": "HTTP/2.0",
                "method": "GET",
                "host": domain,
                "uri": "/en-US/story",
                "headers": {},
            },
        }
        dc_receipt = host.runtime_diagnostic_receipt(
            "caddy", json.dumps(client_disconnected), domain
        )
        self.assertEqual(
            dc_receipt,
            (
                "warn",
                "Caddy incomplete response (client disconnected)",
                {
                    "responsePhase": "writing",
                    "targetClass": "peer-loopback",
                    "httpProtocol": "HTTP/2.0",
                    "edgeHop": "public-edge",
                    "requestClass": "page",
                    "pageSection": "story",
                },
                None,
            ),
        )

        timed_out = {
            **client_disconnected,
            "error": "writing: write tcp 172.18.0.2:443->198.51.100.25:17959: write: connection timed out",
        }
        timeout_receipt = host.runtime_diagnostic_receipt(
            "caddy", json.dumps(timed_out), domain
        )
        self.assertEqual(timeout_receipt[0], "warn")
        self.assertEqual(timeout_receipt[1], "Caddy incomplete response (timeout)")
        self.assertNotIn("198.51.100.25", json.dumps(timeout_receipt))

        delayed_close = {
            "level": "error",
            "logger": "http.handlers.reverse_proxy",
            "msg": "failed to closed connections after delay",
            "error": "write tcp 127.0.0.1:19381->127.0.0.1:37018: write: broken pipe",
            "delay": 600,
        }
        delayed_receipt = host.runtime_diagnostic_receipt(
            "caddy", json.dumps(delayed_close), domain
        )
        self.assertEqual(
            delayed_receipt,
            (
                "error",
                "Caddy delayed stream close",
                {
                    "streamCloseDelaySeconds": "600",
                    "streamCloseError": "broken-pipe",
                },
                None,
            ),
        )
        self.assertNotIn("37018", json.dumps(delayed_receipt))

    def test_collected_postgres_errors_reach_spool_and_redacted_archive(self):
        proc = MagicMock()
        proc.stderr = io.StringIO(
            "2026-12-11T13:58:46Z [1] ERROR:  column secret_field does not exist\n"
            "2026-12-11T13:58:47Z [1] STATEMENT: select secret_field\n"
            "2026-12-11T13:58:48Z [2] ERROR:  column secret_field does not exist\n"
        )
        proc.stdout = io.StringIO()
        proc.wait.return_value = 0
        with closing(sqlite3.connect(":memory:")) as db, patch.object(
            host.subprocess, "Popen", return_value=proc
        ):
            edge.spool(db)
            db.execute("CREATE TABLE lines(day,source,line)")
            host.collect_logs(
                db, "db", 1, 2, "postgres", {"node": "s1", "domain": "example.test"}
            )
            (payload,) = db.execute("SELECT payload FROM reports").fetchone()
            rows = db.execute("SELECT source,line FROM lines").fetchall()
            self.assertEqual(len(rows), 1)
            self.assertNotIn("secret_field", repr(rows) + payload)
            report = json.loads(payload)
            self.assertEqual(report["metadata"][0]["occurrences"], 2)
            self.assertEqual(report["level"], "error")

    def test_app_log_failures_record_deploy_gaps_and_keep_other_errors(self):
        cases = [
            ("Error: No such container: app", False, False, "app container"),
            ("Error: container is being removed", True, False, "drain is active"),
            ("Error: container is being removed", False, True, "was recreated"),
            ("Error: container is being removed", False, False, None),
            ("Error: client does not have permission", True, True, None),
            ("Error: dial unix: no such file or directory", True, True, None),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            cfg = {
                "node": "s1",
                "domain": "example.test",
                "zone_dir": tmp,
                "drain_dir": tmp,
            }
            old = {"status": "running", "id": "old"}
            new = {
                "status": "running",
                "id": "new",
                "started": "1970-01-01T00:01:15Z",
            }
            marker = Path(tmp, "s1")
            for error, drain, recreated, reason in cases:
                with self.subTest(error=error, drain=drain, recreated=recreated), closing(
                    sqlite3.connect(":memory:")
                ) as db:
                    if drain:
                        marker.touch()
                    else:
                        marker.unlink(missing_ok=True)
                    db.execute("CREATE TABLE lines(day,source,line)")
                    proc = MagicMock()
                    proc.stderr = io.StringIO(
                        f"1970-01-01T00:01:15Z original app stderr\n{error}\n"
                    )
                    proc.stdout = io.StringIO()
                    proc.wait.return_value = 1
                    with patch.object(host.subprocess, "Popen", return_value=proc), patch.object(
                        host, "snapshot", return_value=new if recreated else old
                    ), patch.object(host.sys, "stdout", new_callable=io.StringIO) as log:
                        if reason:
                            host.collect_logs(db, "app", 50, 100, cfg=cfg, before=old)
                            self.assertIn("Known deploy gap for app", log.getvalue())
                            lines = db.execute("SELECT line FROM lines ORDER BY rowid").fetchall()
                            self.assertEqual(len(lines), 2)
                            self.assertIn("original app stderr", lines[0][0])
                            self.assertIn(reason, json.loads(lines[1][0])["message"])
                        else:
                            with self.assertRaisesRegex(RuntimeError, error):
                                host.collect_logs(db, "app", 50, 100, cfg=cfg, before=old)

    def test_missing_database_during_log_read_is_still_a_failure(self):
        proc = MagicMock()
        proc.stderr = io.StringIO("Error: No such container: db\n")
        proc.stdout = io.StringIO()
        proc.wait.return_value = 1
        with patch.object(host.subprocess, "Popen", return_value=proc):
            with self.assertRaisesRegex(RuntimeError, "Error: No such container: db"):
                host.collect_logs(None, "db", 50, 100, role="postgres")

    def test_container_events_and_replacements(self):
        ok = {"status": "running", "id": "a", "restarts": 0}
        self.assertFalse(host.changed(None, ok))
        self.assertFalse(host.changed(ok, ok.copy()))
        self.assertTrue(host.changed(ok, {**ok, "restarts": 1}))
        self.assertTrue(host.changed(ok, {**ok, "id": "b"}))
        self.assertTrue(host.changed(None, {"status": "missing"}))

    def test_only_exact_canary_verified_replacement_is_archived_without_an_alert(self):
        old = {"status": "running", "id": "old", "restarts": 0, "oom": False, "exit": 0}
        new = {**old, "id": "new"}
        cases = [
            (new, ["old", "new"], [], False),
            (new, ["other", "new"], [], True),
            (new, [], [], True),
            ({**new, "status": "exited", "exit": 1}, ["old", "new"], [], True),
            ({**new, "restarts": 1}, ["old", "new"], [], True),
            (new, ["old", "new"], [{"Action": "oom"}], True),
            (new, ["old", "new"], [{"Action": "die", "Actor": {"Attributes": {
                "exitCode": "1",
            }}}], True),
        ]
        for current, receipt, events, alert in cases:
            with self.subTest(current=current, receipt=receipt, events=events), closing(
                sqlite3.connect(":memory:")
            ) as db:
                edge.spool(db)
                edge.save_setting(db, "container:app", old)
                db.execute("CREATE TABLE lines(day,source,line)")

                def event_command(*args):
                    if "container=app" in args:
                        return b"\n".join(json.dumps(event).encode() for event in events)
                    return b""

                with patch.object(host, "snapshot", side_effect=lambda name: (
                    current if name == "app" else old
                )), patch.object(host, "command", side_effect=event_command), patch.object(
                    host, "drift", return_value=""
                ), patch.object(host, "collect_logs"), patch.object(
                    host.subprocess, "run",
                ) as logs:
                    logs.return_value.stderr = b""
                    host.monitor(
                        {"HA_APP_CONTAINER": "app", "HA_LOCAL_PG": "db"},
                        {"node": "s1", "caddy": "edge"},
                        db, db, 0, 100, receipt,
                    )

                reports = db.execute("SELECT payload FROM reports").fetchall()
                lines = db.execute("SELECT line FROM lines").fetchall()
                self.assertEqual(len(reports), int(alert))
                if alert:
                    self.assertEqual(json.loads(reports[0][0])["level"], "error")
                else:
                    self.assertIn("passed the deployment canary", lines[0][0])
                self.assertEqual(edge.load_setting(db, "container:app", None), current)

    def test_collection_keeps_its_cursor_while_the_deploy_canary_is_pending(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            archive = root / "logs"
            archive.mkdir()
            with (archive / ".app-replacement").open("w") as receipt:
                fcntl.flock(receipt, fcntl.LOCK_EX | fcntl.LOCK_NB)
                state = root / "state.json"
                with patch.object(host.reporter, "load_env", return_value={
                    "HA_APP_DIR": tmp,
                }), patch.object(host.reporter, "settings", return_value={
                    "state": str(state),
                    "archive": str(archive),
                }), patch.object(host.sys, "argv", ["host-evidence.py"]), patch.object(
                    host, "monitor",
                ) as monitor, patch.object(
                    host.sys, "stdout", new_callable=io.StringIO
                ) as log:
                    self.assertEqual(host.main(), 0)
                    monitor.assert_not_called()
                    self.assertIn("Known deploy gap", log.getvalue())
                self.assertFalse(state.with_suffix(".sqlite3").exists())


if __name__ == "__main__":
    unittest.main()
