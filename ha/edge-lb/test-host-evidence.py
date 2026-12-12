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
