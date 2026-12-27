#!/usr/bin/env python3
"""Credential-free public smoke check; never treats publication as Flux readiness."""
import argparse
import datetime
import json
import os
from pathlib import Path
import re
import socket
import ssl
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request

BASE = "https://mcp.labiraus.com"
LIMIT = 512 * 1024
TRANSPORT_PATHS = ("/mcp", "/sse", "/messages", "/message")
PRIVATE_ISSUER_PATHS = ("/.pomerium/mcp", "/.pomerium/mcp/register",
                        "/.pomerium/mcp/authorize", "/.pomerium/mcp/token")
STATELESS_PROTOCOL = "2026-07-28"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def inspect_response(path, status, headers, body):
    """Return public metadata only, never cookies, response bodies or redirect queries."""
    result = {"path": path, "status": status, "ok": False}
    if path in PRIVATE_ISSUER_PATHS:
        result["ok"] = status == 403
        if not result["ok"]:
            result["error"] = "expected_private_issuer_403"
        return result
    content_type = headers.get("Content-Type", "").split(";")[0].strip()
    result["content_type"] = content_type
    if status == 503 and body.strip() == b"no healthy upstream":
        result["error"] = "no_healthy_upstream"
        return result
    if path == "/api/auth/status" or path in TRANSPORT_PATHS:
        if status in (302, 303, 307):
            location = urllib.parse.urlsplit(headers.get("Location", ""))
            target = urllib.parse.urljoin(BASE + path, headers.get("Location", ""))
            parsed = urllib.parse.urlsplit(target)
            result["ok"] = (parsed.scheme == "https" and parsed.hostname == "mcp.labiraus.com"
                            and parsed.path in ("/oauth2/start", "/oauth2/sign_in")) or (
                parsed.scheme == "https" and parsed.hostname == "accounts.google.com"
                and parsed.path.startswith("/o/oauth2/"))
            result["redirect_host"] = location.hostname
            result["redirect_path"] = location.path
        elif path == "/api/auth/status" and status == 200 and content_type == "application/json":
            try:
                data = json.loads(body)
                result["ok"] = isinstance(data, dict) and data.get("valid") is False and data.get("mode") == "none"
            except (ValueError, TypeError):
                pass
        elif status == 401 or (path in TRANSPORT_PATHS and status == 403):
            result["ok"] = True
        if not result["ok"]:
            result["error"] = "unexpected_anonymous_auth_response"
        return result
    if status != 200 or content_type != "application/json":
        result["error"] = "discovery_requires_200_json"
        return result
    try:
        data = json.loads(body)
        if not isinstance(data, dict):
            raise ValueError("object required")
        if path == "/.well-known/mcp.json":
            server = data.get("server", {})
            result["ok"] = isinstance(server, dict) and server.get("name") == "labiraus" and any(
                isinstance(t, dict) and t.get("type") == "streamable-http" and t.get("url") == BASE + "/mcp"
                for t in data.get("transports", [])
            )
            version = server.get("version") if isinstance(server, dict) else None
            if isinstance(version, str) and len(version) <= 100:
                result["mcp_version"] = version
            versions = data.get("supportedVersions")
            result["advertises_stateless_mcp"] = isinstance(versions, list) and STATELESS_PROTOCOL in versions
        elif path == "/.well-known/oauth-protected-resource":
            result["ok"] = (data.get("resource") == BASE + "/mcp"
                            and data.get("authorization_servers") == [BASE]
                            and "mcp" in data.get("scopes_supported", []))
        elif path == "/.well-known/oauth-authorization-server":
            endpoints = {"authorization_endpoint": "/api/mcp-oauth/authorize",
                         "token_endpoint": "/mcp-oauth/token",
                         "registration_endpoint": "/mcp-oauth/register",
                         "revocation_endpoint": "/mcp-oauth/revoke"}
            result["ok"] = (data.get("issuer") == BASE
                            and all(data.get(key) == BASE + value for key, value in endpoints.items())
                            and data.get("code_challenge_methods_supported") == ["S256"]
                            and data.get("response_types_supported") == ["code"]
                            and data.get("token_endpoint_auth_methods_supported") == ["none"]
                            and "mcp" in data.get("scopes_supported", [])
                            and set(data.get("grant_types_supported", [])) == {"authorization_code", "refresh_token"})
        if not result["ok"]:
            result["error"] = "unexpected_discovery_contract"
    except (ValueError, TypeError):
        result["error"] = "invalid_discovery_json"
    return result


def error_category(error):
    if isinstance(error, urllib.error.URLError):
        error = error.reason
    if isinstance(error, ssl.SSLCertVerificationError):
        return "tls_certificate_verification_failed"
    if isinstance(error, socket.gaierror):
        return "dns_lookup_failed"
    if isinstance(error, (TimeoutError, socket.timeout)):
        return "connection_timeout"
    if isinstance(error, ConnectionResetError):
        return "connection_reset"
    return "connection_failed"


def error_details(error):
    if isinstance(error, urllib.error.URLError):
        error = error.reason
    details = {"error": error_category(error), "exception": type(error).__name__}
    if isinstance(error, ssl.SSLError):
        details["tls_reason"] = getattr(error, "reason", None)
    if isinstance(error, ssl.SSLCertVerificationError):
        details["verify_code"] = getattr(error, "verify_code", None)
        details["verify_message"] = getattr(error, "verify_message", None)
    return details


def probe():
    host = urllib.parse.urlsplit(BASE).hostname
    report = {"time": datetime.datetime.now(datetime.timezone.utc).isoformat(), "ok": False, "checks": []}
    stage = "dns"
    try:
        report["addresses"] = sorted({x[4][0] for x in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)})
        context = ssl.create_default_context()
        stage = "tcp"
        with socket.create_connection((host, 443), timeout=10) as raw:
            stage = "tls"
            with context.wrap_socket(raw, server_hostname=host) as connection:
                cert = connection.getpeercert()
                report["tls"] = {"version": connection.version(), "expires": cert.get("notAfter"),
                                 "dns_names": [v for k, v in cert.get("subjectAltName", []) if k == "DNS"]}
    except OSError as error:
        report.update(error_details(error))
        report["stage"] = stage
        return report
    opener = urllib.request.build_opener(NoRedirect, urllib.request.HTTPSHandler(context=context))
    for path in ("/.well-known/mcp.json", "/.well-known/oauth-protected-resource",
                 "/.well-known/oauth-authorization-server", "/api/auth/status", *PRIVATE_ISSUER_PATHS):
        try:
            req = urllib.request.Request(BASE + path, headers={"Accept": "application/json", "User-Agent": "homelab-public-smoke/1.0"})
            try:
                response = opener.open(req, timeout=10)
            except urllib.error.HTTPError as error:
                response = error
            with response:
                body = b"" if path in PRIVATE_ISSUER_PATHS else response.read(LIMIT + 1)
                if len(body) > LIMIT:
                    result = {"path": path, "ok": False, "error": "response_too_large"}
                else:
                    result = inspect_response(path, response.status, response.headers, body)
        except (OSError, urllib.error.URLError) as error:
            result = {"path": path, "ok": False, **error_details(error)}
        report["checks"].append(result)
    report["checks"].extend(transport_checks(opener))
    report["ok"] = all(c["ok"] for c in report["checks"])
    return report


def transport_checks(opener):
    """Exercise both /mcp handlers and legacy SSE without reading any response bodies."""
    routes = [(path, None) for path in TRANSPORT_PATHS] + [("/mcp", STATELESS_PROTOCOL)]
    for path, protocol in routes:
        for forged in (False, True):
            headers = {"Accept": "application/json, text/event-stream", "Content-Type": "application/json"}
            if forged:
                headers.update({"X-Auth-Request-Email": "oliver@labiraus.com", "X-Forwarded-Email": "oliver@labiraus.com",
                                "X-Forwarded-Client-Cert": 'URI=spiffe://homelab/users/oliver@labiraus.com'})
            params = {"uri": "homelab://mcp/postgres/auth/users/count"}
            if protocol:
                headers.update({"MCP-Protocol-Version": protocol, "Mcp-Method": "resources/read",
                                "Mcp-Name": params["uri"]})
                params["_meta"] = {
                    "io.modelcontextprotocol/protocolVersion": protocol,
                    "io.modelcontextprotocol/clientInfo": {"name": "homelab-public-smoke", "version": "1"},
                    "io.modelcontextprotocol/clientCapabilities": {},
                }
            body = None if path == "/sse" else json.dumps({"jsonrpc": "2.0", "id": 1, "method": "resources/read",
                                                           "params": params}).encode()
            req = urllib.request.Request(BASE + path, data=body, headers=headers)
            try:
                try:
                    response = opener.open(req, timeout=10)
                except urllib.error.HTTPError as error:
                    response = error
                with response:
                    result = inspect_response(path, response.status, response.headers, b"")
            except (OSError, urllib.error.URLError) as error:
                result = {"path": path, "ok": False, **error_details(error)}
            result["identity_probe"] = "forged_headers" if forged else "anonymous"
            if protocol:
                result["mcp_protocol"] = protocol
            yield result


def discovered_version(report):
    return next((c.get("mcp_version") for c in report["checks"] if c["path"] == "/.well-known/mcp.json"), None)


def uat_version(value):
    # Only reflect bounded, recognized version strings in GitHub annotations.
    return value if isinstance(value, str) and re.fullmatch(r"0\.0\.0-uat\.[0-9]{1,20}", value) else None


def require_version(report, expected):
    if not expected:
        return report
    report["expected_mcp_version"] = expected
    if report["ok"] and discovered_version(report) != expected:
        report["ok"] = False
        report["error"] = "published_mcp_version_not_observed"
    return report


def failure_summary(report):
    """Group repeated failures without reflecting response text or redirect URLs."""
    if report.get("error") == "published_mcp_version_not_observed":
        wanted = uat_version(report.get("expected_mcp_version"))
        observed = uat_version(discovered_version(report))
        if wanted:
            return (f"Expected MCP {wanted}, observed {observed or 'no recognized UAT version'}. "
                    "Check the flux-apps MCP pin and the child OCIRepository")
    if "error" in report:
        return report["error"]
    groups = {}
    for check in report["checks"]:
        if check["ok"]:
            continue
        reason = check["error"]
        if "status" in check:
            reason = f"HTTP {check['status']} ({reason})"
        groups.setdefault(reason, set()).add(check["path"])
    details = [f"{reason} on {', '.join(sorted(paths))}" for reason, paths in groups.items()]
    if any(c["path"] == "/.well-known/oauth-authorization-server" and c.get("status") == 503
           for c in report["checks"]):
        details.append("Check ready endpoints for homelab-external and the Gateway's mcp-oauth provider")
    return ". ".join(details)


def connection_diagnostics():
    """Public certificate and HTTP-01 routing evidence; never an application pass."""
    host = urllib.parse.urlsplit(BASE).hostname
    result = {}
    try:
        tls = subprocess.run(
            ["openssl", "s_client", "-connect", host + ":443", "-servername", host,
             "-verify_hostname", host, "-verify_return_error", "-showcerts"],
            input=b"", capture_output=True, timeout=12,
        )
        result["tls_verification_exit"] = tls.returncode
        start = tls.stdout.find(b"-----BEGIN CERTIFICATE-----")
        end = tls.stdout.find(b"-----END CERTIFICATE-----")
        if 0 <= start < end and end - start < 65536:
            certificate = tls.stdout[start:end + len(b"-----END CERTIFICATE-----")]
            parsed = subprocess.run(
                ["openssl", "x509", "-noout", "-subject", "-issuer", "-dates", "-ext", "subjectAltName"],
                input=certificate, capture_output=True, timeout=5,
            )
            if parsed.returncode == 0:
                result["presented_public_certificate"] = parsed.stdout.decode("utf-8", "replace")[:4000]
    except (OSError, subprocess.TimeoutExpired) as error:
        result["certificate_diagnostic_error"] = type(error).__name__
    # HTTP-01 must be publicly routable on port 80. No real token, cookie or identity is sent.
    path = "/.well-known/acme-challenge/homelab-readonly-probe"
    opener = urllib.request.build_opener(NoRedirect)
    try:
        request = urllib.request.Request("http://" + host + path, headers={"User-Agent": "homelab-public-smoke/1.0"})
        try:
            response = opener.open(request, timeout=10)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            location = urllib.parse.urlsplit(response.headers.get("Location", ""))
            result["http01_route"] = {"path": path, "status": response.status,
                "server": response.headers.get("Server", "")[:200],
                "content_type": response.headers.get("Content-Type", "")[:100],
                "redirect_host": location.hostname, "redirect_path": location.path[:200]}
    except (OSError, urllib.error.URLError, ValueError) as error:
        result["http01_route"] = error_details(error)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--attempts", type=int, default=1)
    parser.add_argument("--interval", type=int, default=30)
    parser.add_argument("--output", default="public-endpoints.json")
    parser.add_argument("--expected-mcp-version", default="")
    args = parser.parse_args()
    if not 1 <= args.attempts <= 12 or not 0 <= args.interval <= 60:
        parser.error("attempts must be 1..12 and interval 0..60 seconds")
    reports = []
    for attempt in range(args.attempts):
        report = require_version(probe(), args.expected_mcp_version)
        if not report["ok"] and attempt + 1 == args.attempts:
            report["connection_diagnostics"] = connection_diagnostics()
        reports.append(report)
        print(json.dumps(report), flush=True)
        Path(args.output).write_text(json.dumps({"target": BASE, "attempts": reports,
            "cluster_reconciliation": "unverified", "authenticated_functionality": "not_tested"}, indent=2) + "\n")
        if report["ok"]:
            break
        if attempt + 1 < args.attempts:
            time.sleep(args.interval)
    ok = reports[-1]["ok"]
    message = ("Public TLS, discovery and anonymous auth checks passed. " if ok else
               f"Public endpoint checks failed. {failure_summary(reports[-1])}. ")
    if ok and uat_version(args.expected_mcp_version):
        message += f"Discovery matched MCP {args.expected_mcp_version}. "
    message += "Flux reconciliation and authenticated functionality are unverified."
    print(message)
    if os.environ.get("GITHUB_ACTIONS") == "true" and not ok:
        print("::error::" + message)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
            summary.write("### Public endpoint validation\n\n" + message + "\n\nSee the sanitized JSON artifact for DNS/TLS and per-path results. No credentials or cluster mutations are used.\n")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
