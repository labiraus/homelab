"""Synthetic authority and document service for test-mcp-image.sh only."""
import base64
import http.client
import http.server
import json
import sys
import threading
from urllib.parse import parse_qs, urlsplit

ACCOUNT = "reader@example.invalid"
CREDENTIAL = "Bearer disposable-fixture"
OBJECT = "/api/documents/object"
KEY = "fixture/exact.txt"
URI = "homelab://mcp/minio/documents/objects/" + KEY
TEXT = "\t  Ashfall “council”\r\nsecond line\n\n "
BINARY = b"\x00\xff\r\n\t "


class Authority(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, data=b"", content_type="application/json", authenticated=False):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        if authenticated:
            self.send_header("X-Auth-Request-Email", ACCOUNT)
        self.end_headers()
        self.wfile.write(data)

    def check_proxy(self):
        assert self.headers.get("X-Forwarded-Email") == ACCOUNT
        assert self.headers.get("UserID") == ACCOUNT
        assert not self.headers.get("Authorization") and not self.headers.get("Cookie")

    def do_GET(self):
        route = urlsplit(self.path)
        if self.path == "/api/mcp-oauth/check":
            allowed = self.headers.get("Authorization") == CREDENTIAL
            return self.reply(200 if allowed else 401, authenticated=allowed)
        self.check_proxy()
        assert route.path == OBJECT and parse_qs(route.query) == {"objectKey": [KEY]}
        self.reply(200, self.server.payload, self.server.content_type)

    def do_PUT(self):
        self.check_proxy()
        assert self.path == OBJECT
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        assert body["objectKey"] == KEY
        if "text" in body:
            assert body["text"] == TEXT
            data = body["text"].encode()
        else:
            data = base64.b64decode(body["base64"], validate=True)
            assert data == BINARY
        self.server.payload = data
        self.server.content_type = body["contentType"]
        self.reply(200, b'{"stored":true}')


def request(path, body=None, headers=None, expected=200):
    conn = http.client.HTTPConnection("127.0.0.1", 8080, timeout=6)
    conn.request("POST" if body else "GET", path,
                 json.dumps(body) if body else None,
                 {"Accept": "application/json, text/event-stream",
                  "Content-Type": "application/json", **(headers or {})})
    response = conn.getresponse()
    assert response.status == expected, (path, response.status, expected)
    return response


def event(stream, expected):
    assert stream.getheader("Content-Type").startswith("text/event-stream")
    kind = None
    for line in stream:
        if line.startswith(b"event:"):
            kind = line[6:].strip().decode()
        if line.startswith(b"data:"):
            assert kind == expected, (kind, expected)
            return line[5:].strip().decode()
    raise AssertionError("No SSE payload")


def exercise(version, protocol):
    legacy = protocol == "2024-11-05"
    stateless = protocol == "2026-07-28"
    headers = {"Authorization": CREDENTIAL, "X-Forwarded-Email": "untrusted@example.invalid"}
    stream = request("/sse", headers=headers) if legacy else None
    path = event(stream, "endpoint") if legacy else "/mcp"
    if legacy:
        assert path.startswith("/messages?sessionId=")
    client = {"name": "fixture", "version": "1"}

    def call(method, params, number):
        call_headers = headers.copy()
        if stateless:
            call_headers.update({"MCP-Protocol-Version": protocol, "Mcp-Method": method})
            if method in ("tools/call", "resources/read"):
                call_headers["Mcp-Name"] = params.get("name") or params["uri"]
            params["_meta"] = {
                "io.modelcontextprotocol/protocolVersion": protocol,
                "io.modelcontextprotocol/clientInfo": client,
                "io.modelcontextprotocol/clientCapabilities": {},
            }
        body = {"jsonrpc": "2.0", "id": number, "method": method, "params": params}
        with request(path, body, call_headers, expected=202 if legacy else 200) as response:
            if stateless:
                assert response.getheader("MCP-Session-Id") is None
            if not legacy and method == "initialize":
                headers["MCP-Session-Id"] = response.getheader("MCP-Session-Id")
                assert headers["MCP-Session-Id"]
            result = json.loads(event(stream or response, "message"))
        assert result["id"] == number and "error" not in result, result
        assert not result["result"].get("isError"), result
        return result["result"]

    try:
        if stateless:
            result = call("server/discover", {}, 1)
            assert result["supportedVersions"][0] == protocol
            assert result["_meta"]["io.modelcontextprotocol/serverInfo"]["version"] == version
        else:
            result = call("initialize", {"protocolVersion": protocol, "capabilities": {},
                                         "clientInfo": client}, 1)
            assert result["serverInfo"]["version"] == version and result["protocolVersion"] == protocol
            with request(path, {"jsonrpc": "2.0", "method": "notifications/initialized"}, headers, 202) as ack:
                assert ack.read() == b""
        names = {tool["name"] for tool in call("tools/list", {}, 2)["tools"]}
        assert {n for n in names if n.startswith("worldbuilder.")} == {
            "worldbuilder." + n for n in ("worlds", "canon", "search", "record", "propose")}
        for i, (tool, key, value, mime, field) in enumerate([
            ("putTextObject", "text", TEXT, "text/plain; charset=utf-8", "text"),
            ("putObject", "base64", base64.b64encode(BINARY).decode(), "application/octet-stream", "blob"),
        ]):
            name = "minio.documents." + tool
            assert name in names
            call("tools/call", {"name": name, "arguments": {
                "objectKey": KEY, "body": {key: value, "contentType": mime}}}, 3 + i * 2)
            contents = call("resources/read", {"uri": URI}, 4 + i * 2)["contents"]
            assert len(contents) == 1 and contents[0][field] == value
        print("PASS", protocol, "server/discover" if stateless else "initialize",
              "tools, exact text and binary round trips")
    finally:
        if stream:
            stream.close()


def main(version):
    with http.server.ThreadingHTTPServer(("127.0.0.1", 9080), Authority) as authority:
        threading.Thread(target=authority.serve_forever, daemon=True).start()
        with request("/.well-known/mcp.json") as discovery:
            manifest = json.load(discovery)
            assert manifest["server"]["version"] == version
            assert manifest["supportedVersions"][0] == "2026-07-28"
        read = {"jsonrpc": "2.0", "id": 1, "method": "resources/read", "params": {"uri": URI}}
        for path in ("/mcp", "/sse", "/message", "/messages"):
            for headers in ({}, {"X-Forwarded-Email": ACCOUNT, "UserID": ACCOUNT},
                            {"Authorization": "Bearer invalid"}):
                with request(path, None if path == "/sse" else read, headers, 401) as refused:
                    assert "Bearer" in refused.getheader("WWW-Authenticate", "")
        print("PASS discovery version and native identity refusal on all four routes")
        for protocol in ("2026-07-28", "2025-11-25", "2024-11-05"):
            exercise(version, protocol)
        authority.shutdown()
        print("PASS both MCP transports")


if __name__ == "__main__":
    if sys.argv[0] != "-c" or not __debug__:
        raise SystemExit("Run bash scripts/validation/test-mcp-image.sh inside the disposable fixture")
    main(sys.argv[1])
