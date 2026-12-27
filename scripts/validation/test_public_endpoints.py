import importlib.util
import json
from pathlib import Path
import ssl
import subprocess
import unittest
from unittest.mock import patch, MagicMock
from urllib.error import HTTPError

spec = importlib.util.spec_from_file_location("public_endpoints", Path(__file__).with_name("public-endpoints.py"))
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)


class PublicEndpointTests(unittest.TestCase):
    def inspect(self, path, data, status=200, headers=None):
        return smoke.inspect_response(path, status, headers or {"Content-Type": "application/json"}, json.dumps(data).encode())

    def test_discovery_requires_actual_labiraus_contract(self):
        body = {"server": {"name": "labiraus", "version": "0.0.0-uat.123"},
                "transports": [{"type": "streamable-http", "url": smoke.BASE + "/mcp"}]}
        self.assertTrue(self.inspect("/.well-known/mcp.json", body)["ok"])
        self.assertFalse(self.inspect("/.well-known/mcp.json", body)["advertises_stateless_mcp"])
        body["supportedVersions"] = ["2026-07-28", "2025-11-25"]
        self.assertTrue(self.inspect("/.well-known/mcp.json", body)["advertises_stateless_mcp"])
        body["transports"][0]["url"] = "https://unrelated.example/mcp"
        self.assertFalse(self.inspect("/.well-known/mcp.json", body)["ok"])
        self.assertFalse(self.inspect("/.well-known/mcp.json", {"server": None})["ok"])

    def test_filter_page_and_redirect_are_not_discovery_success(self):
        for status in (200, 302, 403, 503):
            self.assertFalse(self.inspect("/.well-known/mcp.json", "block page", status, {"Content-Type": "text/html"})["ok"])

    def test_unavailable_issuer_and_transports_are_reported_once_per_path(self):
        path = "/.well-known/oauth-authorization-server"
        issuer = smoke.inspect_response(path, 503, {}, b"no healthy upstream\n")
        self.assertFalse(issuer["ok"])
        self.assertEqual(issuer["error"], "no_healthy_upstream")
        checks = [issuer, self.inspect("/api/auth/status", {}, 401)]
        for route in smoke.TRANSPORT_PATHS:
            checks.extend([self.inspect(route, {}, 503)] * 2)
        summary = smoke.failure_summary({"checks": checks})
        self.assertIn("HTTP 503 (no_healthy_upstream) on " + path, summary)
        self.assertIn("homelab-external", summary)
        self.assertEqual(summary.count("unexpected_anonymous_auth_response"), 1)
        self.assertEqual(summary.count("/sse"), 1)
        self.assertNotIn("/api/auth/status", summary)

    def test_failure_summary_keeps_transport_errors_and_never_echoes_bodies(self):
        self.assertEqual(smoke.failure_summary({"error": "connection_timeout", "checks": []}),
                         "connection_timeout")
        response = smoke.inspect_response("/.well-known/mcp.json", 503, {}, b"no healthy upstream: private")
        summary = smoke.failure_summary({"checks": [response]})
        self.assertIn("HTTP 503 (discovery_requires_200_json)", summary)
        self.assertNotIn("private", summary)
        self.assertNotIn("homelab-external", summary)

    def test_oauth_resource_is_bound_to_our_host(self):
        data = {"resource": smoke.BASE + "/mcp", "authorization_servers": [smoke.BASE], "scopes_supported": ["mcp"]}
        self.assertTrue(self.inspect("/.well-known/oauth-protected-resource", data)["ok"])
        for servers in (["https://accounts.google.com"], [smoke.BASE, "https://unrelated.example"], []):
            self.assertFalse(self.inspect("/.well-known/oauth-protected-resource", {**data, "authorization_servers": servers})["ok"])
        data["resource"] = "https://unrelated.example/mcp"
        self.assertFalse(self.inspect("/.well-known/oauth-protected-resource", data)["ok"])

    def test_native_issuer_requires_pinned_endpoints_and_pkce(self):
        data = {"issuer": smoke.BASE, "authorization_endpoint": smoke.BASE + "/api/mcp-oauth/authorize",
                "token_endpoint": smoke.BASE + "/mcp-oauth/token", "registration_endpoint": smoke.BASE + "/mcp-oauth/register",
                "revocation_endpoint": smoke.BASE + "/mcp-oauth/revoke", "code_challenge_methods_supported": ["S256"],
                "response_types_supported": ["code"], "token_endpoint_auth_methods_supported": ["none"],
                "scopes_supported": ["mcp"], "grant_types_supported": ["authorization_code", "refresh_token"]}
        path = "/.well-known/oauth-authorization-server"
        self.assertTrue(self.inspect(path, data)["ok"])
        for key, value in (("issuer", "https://unrelated.example"), ("token_endpoint", "http://mcp.labiraus.com/mcp-oauth/token"),
                           ("registration_endpoint", "https://unrelated.example/register"), ("code_challenge_methods_supported", ["plain"]),
                           ("response_types_supported", ["token"]), ("grant_types_supported", ["authorization_code"]),
                           ("scopes_supported", [])):
            self.assertFalse(self.inspect(path, {**data, key: value})["ok"], key)

    def test_private_issuer_requires_gateway_denial_even_for_login_redirects(self):
        for path in smoke.PRIVATE_ISSUER_PATHS:
            self.assertTrue(self.inspect(path, {}, 403)["ok"])
            for status in (200, 302, 401, 404, 500, 503):
                result = self.inspect(path, {}, status, {"Location": "/oauth2/start?state=private"})
                self.assertFalse(result["ok"])
                self.assertEqual(result["error"], "expected_private_issuer_403")
                self.assertNotIn("state=", json.dumps(result))

    def test_probe_checks_all_private_issuer_paths_without_reading_responses(self):
        opener = MagicMock()
        private_body = MagicMock(closed=False)

        def reply(req, timeout):
            if "/.pomerium/" in req.full_url:
                raise HTTPError(req.full_url, 403, "Forbidden", {}, private_body)
            raise TimeoutError()

        opener.open.side_effect = reply
        with patch.object(smoke.socket, "getaddrinfo", return_value=[]), \
             patch.object(smoke.socket, "create_connection"), \
             patch.object(smoke.ssl, "create_default_context"), \
             patch.object(smoke.urllib.request, "build_opener", return_value=opener):
            report = smoke.probe()
        paths = ["/.pomerium/mcp" + suffix for suffix in ("", "/register", "/authorize", "/token")]
        checks = [c for c in report["checks"] if c["path"] in paths]
        self.assertCountEqual([c["path"] for c in checks], paths)
        self.assertTrue(all(c["ok"] for c in checks))
        requests = [c.args[0] for c in opener.open.call_args_list if "/.pomerium/" in c.args[0].full_url]
        self.assertCountEqual([req.full_url for req in requests], [smoke.BASE + path for path in paths])
        for req in requests:
            self.assertEqual(req.get_method(), "GET")
            self.assertNotIn("Authorization", req.headers)
        private_body.read.assert_not_called()

    def test_anonymous_identity_must_not_be_valid(self):
        self.assertTrue(self.inspect("/api/auth/status", {"mode": "none", "valid": False})["ok"])
        self.assertFalse(self.inspect("/api/auth/status", {"mode": "oidc", "valid": True})["ok"])
        self.assertFalse(self.inspect("/api/auth/status", {}, 403)["ok"])

    def test_transport_must_refuse_data_even_when_discovery_is_public(self):
        for path in smoke.TRANSPORT_PATHS:
            for status in (401, 403):
                self.assertTrue(self.inspect(path, {}, status)["ok"])
            for status in (200, 202, 404, 500, 503):
                self.assertFalse(self.inspect(path, {}, status)["ok"])
            self.assertFalse(self.inspect(path, {}, 200, {"Content-Type": "text/event-stream"})["ok"])
            self.assertTrue(self.inspect(path, {}, 302, {"Location": "/oauth2/start?state=private"})["ok"])

    def test_probe_keeps_legacy_checks_and_refuses_stateless_data_without_reading_it(self):
        opener = MagicMock()
        response = opener.open.return_value.__enter__.return_value
        response.headers = {"Content-Type": "text/event-stream"}
        response.status = 200
        checks = list(smoke.transport_checks(opener))
        self.assertCountEqual([c["path"] for c in checks if "mcp_protocol" not in c],
                              list(smoke.TRANSPORT_PATHS) * 2)
        modern = [(check, call.args[0]) for check, call in zip(checks, opener.open.call_args_list)
                  if check.get("mcp_protocol") == "2026-07-28"]
        self.assertCountEqual([c["identity_probe"] for c, _ in modern], ["anonymous", "forged_headers"])
        for check, req in modern:
            self.assertFalse(check["ok"])
            self.assertEqual(req.full_url, smoke.BASE + "/mcp")
            body = json.loads(req.data)
            self.assertEqual(req.get_header("Mcp-method"), "resources/read")
            self.assertEqual(req.get_header("Mcp-name"), body["params"]["uri"])
            self.assertEqual(req.get_header("Mcp-protocol-version"), "2026-07-28")
            self.assertEqual(body["params"]["_meta"]["io.modelcontextprotocol/protocolVersion"], "2026-07-28")
            self.assertEqual("X-forwarded-email" in req.headers, check["identity_probe"] == "forged_headers")
            self.assertNotIn("Authorization", req.headers)
        response.read.assert_not_called()

    def test_redirect_does_not_leak_query_or_accept_other_origins(self):
        result = self.inspect("/api/auth/status", {}, 302, {"Location": "/oauth2/start?state=private"})
        self.assertTrue(result["ok"])
        self.assertNotIn("private", json.dumps(result))
        for url in ("https://unrelated.example/oauth2/start", "http://mcp.labiraus.com/oauth2/start"):
            self.assertFalse(self.inspect("/api/auth/status", {}, 302, {"Location": url})["ok"])

    def test_tls_failure_never_sends_http(self):
        error = ssl.SSLCertVerificationError(1, "mismatch")
        # Real OpenSSL errors carry a string reason; only URLError.reason wraps an exception.
        error.reason = "CERTIFICATE_VERIFY_FAILED"
        with patch.object(smoke.socket, "getaddrinfo", return_value=[(0, 0, 0, "", ("192.0.2.1", 443))]), \
             patch.object(smoke.socket, "create_connection", side_effect=error), \
             patch.object(smoke.urllib.request, "build_opener") as opener:
            result = smoke.probe()
        self.assertFalse(result["ok"])
        self.assertEqual(result["error"], "tls_certificate_verification_failed")
        self.assertEqual(result["tls_reason"], "CERTIFICATE_VERIFY_FAILED")
        opener.assert_not_called()

    def test_healthy_old_release_does_not_confirm_new_deployment(self):
        report = {"ok": True, "checks": [{"path": "/.well-known/mcp.json", "mcp_version": "local"}]}
        self.assertFalse(smoke.require_version(report, "0.0.0-uat.123")["ok"])
        self.assertEqual(report["error"], "published_mcp_version_not_observed")
        report = {"ok": True, "checks": [{"path": "/.well-known/mcp.json", "mcp_version": "0.0.0-uat.123"}]}
        self.assertTrue(smoke.require_version(report, "0.0.0-uat.123")["ok"])

    def test_version_diagnostics_only_reflect_uat_tags(self):
        def summary(value):
            report = {"ok": True, "checks": [{"path": "/.well-known/mcp.json", "mcp_version": value}]}
            return smoke.failure_summary(smoke.require_version(report, "0.0.0-uat.123"))

        self.assertIn("Expected MCP 0.0.0-uat.123, observed 0.0.0-uat.122", summary("0.0.0-uat.122"))
        for version in (None, "0.0.0-uat.122\n::error::private", "https://example.org/?private"):
            self.assertIn("no recognized UAT version", summary(version))
            self.assertNotIn("private", summary(version))

    def test_version_mismatch_does_not_mask_failed_identity_probe(self):
        report = {"ok": False, "checks": [
            {"path": "/.well-known/mcp.json", "ok": True, "mcp_version": "0.0.0-uat.122"},
            self.inspect("/mcp", {}, 503),
        ]}
        self.assertIn("HTTP 503", smoke.failure_summary(smoke.require_version(report, "0.0.0-uat.123")))

    def test_diagnostics_keep_verification_and_redact_http_redirect(self):
        response = MagicMock()
        response.__enter__.return_value = response
        response.status = 302
        response.headers = {"Location": "https://unrelated.example/path?private=value", "Set-Cookie": "secret=value"}
        opener = MagicMock()
        opener.open.return_value = response
        with patch.object(smoke.subprocess, "run", return_value=subprocess.CompletedProcess([], 1, b"", b"")) as run, \
             patch.object(smoke.urllib.request, "build_opener", return_value=opener):
            report = smoke.connection_diagnostics()
        self.assertIn("-verify_return_error", run.call_args.args[0])
        self.assertIn("-verify_hostname", run.call_args.args[0])
        request = opener.open.call_args.args[0]
        self.assertEqual(request.full_url, "http://mcp.labiraus.com/.well-known/acme-challenge/homelab-readonly-probe")
        self.assertNotIn("Authorization", request.headers)
        self.assertNotIn("private", json.dumps(report))
        self.assertNotIn("secret", json.dumps(report))
        self.assertEqual(report["tls_verification_exit"], 1)
        response.read.assert_not_called()


if __name__ == "__main__":
    unittest.main()
