# Native MCP authorization

Use the [operator activation and restore procedure](../../../docs/authentication.md). Startup checks the application schema and role before enabling the endpoints.

With `MCP_OAUTH_PROVIDER=pomerium`, registration, authorization codes and both token types come from the private Pomerium issuer. The local mode serves existing installations until migration. The Labiraus registry stores credential hashes, preserves consent and enforces single-use grants and family revocation in either mode. The separate Pomerium Data Broker holds session data. Every client needs a new registration and sign-in at migration.

Public registration accepts bounded exact HTTPS or loopback redirect addresses. Browser authorization is confined to the verified OAuth proxy principal and requires same-origin POST plus a separate secure CSRF cookie. Both the gateway and MCP validate credentials against the private authority; native token checks never trust caller identity headers. Existing registered-user validation remains authoritative. Separate SQL and a non-owner runtime role are required; no startup migration, Google token minting or permissive fallback is allowed.

The implementation follows [MCP authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization) and the [OpenAI client contract](https://developers.openai.com/plugins/build/auth). Verify publication and actual client login/document reads for each activated release; dated evidence is in [status](../../../docs/status.md).

Run `MCP_OAUTH_BROWSER_TEST=1 go test -race -run TestBrowserConsent ./mcpauth` from `apps/external` after installing the existing `apps/ui` Playwright dependencies and Chromium. This owned loopback fixture exercises actual secure-cookie consent, null/foreign Origin refusal, both decisions and the client callback. Consent pages use `same-origin` referrer policy so native form POSTs retain their Origin; responses otherwise keep `no-referrer`. The form policy includes only self and the previously validated callback origin, since Chromium checks the return redirect too.
