# Authentication

The [GHCR proxy settings](../helm/bootstrap/flux-infra/values-ghcr.yaml)
select Pomerium for Google login. The [app settings](../helm/bootstrap/flux-apps/values-ghcr.yaml)
also select Pomerium for native MCP OAuth. Clients registered with the
previous issuer must register again, sign in and approve access.
External checks the normalized email against `auth.users`, then verifies
current world authority.
Native MCP clients use the same public issuer URL across the [Pomerium migration](#pomerium-cutover).
Metadata discovery, Google login and authenticated tool execution are distinct gates.

## Browser identity and routing

The shared Go middleware reports `mode`, `email`, `valid` and `invalidReason` through
`/api/auth/status`. Trusted certificate identity uses `mode: certificate`; trusted
proxy identity uses `oidc`; absent identity uses `none`. Unknown registered-user
identity fails application authorization. Never rerun the truncating legacy
`sql/auth.pgsql` seed against a populated registry.

`invalidReason: "identity validation failed"` means an email identity reached the
API, but the registered-user lookup returned an error. Check PostgreSQL readiness,
the `app-db-rw` ready endpoints and application-to-database transport before changing
Google settings or registering the account again. The current UI labels all invalid
statuses "Signed out", including this backend failure. `email is not recognized`
is the separate response for a completed lookup that found no registered account.

The browser route is `mcp.labiraus.com` → the selected proxy → UI or external. The UI reads
`/api/auth/providers`; external publishes the start URL in `OIDC_LOGIN_URL`.
The proxy forwards sanitized identity, with `X-Forwarded-Email` preferred by the
existing API. The API's supported header fallbacks are safe only behind the exact
trusted proxy/mesh boundary. Caller-supplied headers are not authentication.

For oauth2-proxy keep `OAUTH2_PROXY_PASS_HOST_HEADER=true`. Both proxies use the mesh VirtualService
in `helm/infra/oauth2-proxy/templates/upstream-routing.yaml`. Preserving the public
Host lets external enforce same-origin writes; the explicit route avoids
PassthroughCluster against STRICT mTLS. Do not weaken Origin checks to compensate
for broken routing. Keep parent and child Istio provider arrays aligned: parent
values replace lists. Adding the first workload ALLOW policy must preserve all
existing intended routes.

## Google configuration

Use the existing project's Web application OAuth client, not a separate callback
inside each app. Repository-required settings are:

| Setting | Value |
| --- | --- |
| Browser start | `https://mcp.labiraus.com/oauth2/start?rd=https%3A%2F%2Fmcp.labiraus.com%2F` |
| Exact redirect URI | `https://mcp.labiraus.com/oauth2/callback` |
| JavaScript origin / home | `https://mcp.labiraus.com` / `https://mcp.labiraus.com/` |
| Privacy / terms | `/privacy-policy.html` / `/terms-of-service.html` on that host |
| Scopes | `openid email profile` |
| Proxy email domains | `OAUTH2_PROXY_EMAIL_DOMAINS="*"` |
| Intended audience | External, with production publishing for deployed access |
| Secret | `homelab/oauth2-proxy-google` (see [secrets](secrets.md)) |

An Internal Google project restricts sign-in to its Workspace organization.
Changing the audience does not register accounts or grant world membership.
Configure the existing client/project through Google Auth Platform; do not rotate
credentials just to change audience. Provider UI/policy may evolve; confirm the
current project settings before making changes.

Use the Administrator account-management UI to register intended normalized Google
emails. Administrators can manage global Administrator access through the audited
API with final-Administrator protection. Grant Author/Reader world access separately
where appropriate. The legacy `superuser` field/table is a compatibility name,
not a PostgreSQL superuser role. See [governance](worldbuilder/api.md).

Acceptance requires a fresh session for a registered outside-domain account,
`mode: oidc`, `valid: true` and permitted world actions; an unregistered account must
remain invalid and unable to read worlds. The proxy wildcard, lack of an `hd` filter
or a successful Google callback alone does not establish these behaviors. The
latest retained audience/device limitations are in [status](status.md).

## Google callback 403

Check the running image first. The Service name remains
`homelab-oauth2-proxy` for both providers. With Pomerium, check that a
fresh browser reaches `/.pomerium/sign_in`, then Google with the expected
callback. Verify the Data Broker connection and the external account lookup.
Keep callback parameters, cookies and codes private.

The following checks apply to the legacy provider. When oauth2-proxy reports `CSRF token mismatch` on `/oauth2/callback`, compare
the times and paths of other 302 responses between login and callback. A
background request for `/sw.js` or `/favicon.ico` can also start Google login.
A shared CSRF cookie then replaces the one needed by the first callback.
Keep callback query strings, redirect locations, cookie values and OAuth
credentials out of diagnostics.

The [legacy browser proxy](../helm/infra/oauth2-proxy/values.yaml) uses
[per-request CSRF cookies](https://oauth2-proxy.github.io/oauth2-proxy/configuration/overview/).
It keeps Secure, HttpOnly and SameSite=Lax. The configured limit is eight
existing cookies. In v7.15.5 the proxy prunes before setting the newest cookie,
so nine can remain after a redirect. Check both settings in the running Pod
after Flux reconciles. In a fresh browser session, verify that redirects for
`/`, `/sw.js` and `/favicon.ico` set distinct CSRF cookies and leave the first
one intact. Start a new login after a rollout and complete it once. Verify
`/api/auth/status` reports `mode: oidc` and `valid: true` for the registered
account. Do not replay the callback or disable the CSRF check.

## Client certificates

The optional certificate path uses gateway-validated email identity and
`SANITIZE_SET` forwarding of `X-Forwarded-Client-Cert`. It prefers URI SAN
`spiffe://homelab/users/<email>`, with email in the subject also supported.
The application client-auth CA is separate from the SSH user CA.

Use `bash scripts/generate-client-cert.sh init-ca ./.local/auth-certs "Homelab Client CA"`
only when creating a new CA. Issue a client with
`bash scripts/generate-client-cert.sh issue-client ./.local/auth-certs <registered-email>`;
export a password-protected PKCS#12 bundle with the script's `export-p12` command
when browser import is needed. Keep all keys/bundles local-only and protect the
export password. Use the system's verified server trust for HTTPS; a client-auth
CA is not automatically the server certificate issuer.

The gateway's `clientCertificateValidation.enabled` and `secretName` reference
`ingress/homelab-client-ca` containing public `ca.crt`. The Gateway renders
`spec.tls.frontend.default.validation.caCertificateRefs`. Enabling strict client
validation on the shared HTTPS listener makes certificates mandatory before browser
OIDC. Keep normal HTTPS for the shared browser hostname; use a dedicated listener
or hostname for certificate-only access.

## Pomerium cutover

The [proxy chart](../helm/infra/oauth2-proxy/pomerium.yaml) keeps the existing
Service, port, service account and Google redirect URI. In Pomerium mode the
`homelab-oauth2-proxy` workload runs [Pomerium Core](https://github.com/pomerium/pomerium/releases/tag/v0.34.4).
Google returns to `https://mcp.labiraus.com/oauth2/callback`. The Gateway rewrites
the exact root and old start links to the SPA entry and sends sign-out to
`/.pomerium/sign_out`. The browser host stays intact for same-origin writes.
Only the API receives the authenticated email. The registry and world roles
continue to control application access.

Pomerium owns [MCP registration, codes and token issuance](https://www.pomerium.com/docs/capabilities/mcp/reference).
External keeps the existing discovery URLs, consent screen, membership, exact
redirects, resource binding and revocation. Its private mesh route selects the
public authority only for calls from external to the proxy Service. The Gateway
must be denied direct access to `/.pomerium/mcp` and all descendants. Direct
issuance would skip the Labiraus consent and revocation checks.

Pomerium removes its session cookie before passing the consent POST upstream.
After a valid approval, external exchanges the pending request for an HTTP-only
one-minute receipt. The browser follows a 303 to `/mcp-oauth/complete` with
the receipt, original CSRF cookie and Pomerium session. External verifies that
session, atomically consumes the receipt for the same user and asks Pomerium
for a code. No receipt goes into a URL. The subsequent exchange and refresh
require both a valid Labiraus grant and a successful Pomerium response. Both
MCP checks require a current grant and the same identity from Pomerium. An
outage never falls back to local issuance. Labiraus can revoke a family before
Pomerium's own session expires.

### Rollout and rollback

1. Restore healthy Flux dependencies including Longhorn, PostgreSQL, NATS,
   processor and external. Check the running charts and images, current backup,
   [credential names and CA](secrets.md#pomerium-credentials) and the
   [isolated browser test](testing.md#pomerium-browser-and-native-oauth).
   Preserve existing Google and native registry credentials.
2. Check the [GHCR data settings](../helm/bootstrap/flux-data/values-ghcr.yaml)
   first. They request the database once the PostgreSQL release can reconcile. The managed login owns only `pomerium` on `data/app-db`. CNPG restricts
   its network login to that database over TLS, and the database policy admits
   the proxy's labeled pods. Wait for the role and `Database/app-db-pomerium`
   to reconcile. As the database operator, revoke public database privileges
   with `REVOKE ALL ON DATABASE pomerium FROM PUBLIC` and revoke public schema
   privileges with `REVOKE ALL ON SCHEMA public FROM PUBLIC` inside that database.
   Verify the dedicated login has no app access. Pomerium manages only its own
   [Data Broker tables](https://www.pomerium.com/docs/reference/databroker).
3. Before switching traffic, check the live proxy's `issuer-private` DENY policy.
   Require HTTP 403 for public requests to `/.pomerium/mcp` and its
   `register`, `authorize` and `token` paths. An ordinary login redirect or
   401 can still come from oauth2-proxy while the mesh policy propagates.
   During a coordinated login maintenance window publish the
   [proxy overlay](../helm/bootstrap/flux-infra/values-pomerium.yaml). Wait for
   one provider across all ready endpoints. Check private mesh isolation,
   public refusal at the raw issuer paths, browser sign-in, registered and
   unknown accounts, same-origin writes, logout and session persistence across
   a replacement. Preserve the existing MCP CUSTOM provider.
4. Publish the [external overlay](../helm/bootstrap/flux-apps/values-pomerium.yaml)
   only with the verified Pomerium-capable external image. Confirm all ready
   replicas use `MCP_OAUTH_PROVIDER=pomerium`. Check the public issuer,
   anonymous and forged-header refusals, and rejection of previous credentials.
   **Every native client must register again, sign in and approve access.**
   Clear cached registrations in each client. For Codex use
   `codex mcp logout homelab-mcp` followed by `codex mcp login homelab-mcp`.
   Test tool listing and a document read through both transports. Keep all
   other paths closed until these checks pass.

For stages 3 and 4 merge the named overlay into the same directory's
`values-ghcr.yaml` using `bash scripts/build/merge-helm-values.sh` with the
base, overlay and output filenames. Review the diff, commit, push, and verify
both the parent and child through [Flux](operations.md#read-only-discovery).
The separate overlays keep ordinary image publication from changing providers.

Before reopening a previous provider or exposing a restored store, drain
issuance and run [the grant reset](../sql/mcp/revoke-after-restore.sql) in the
application database so dormant credentials cannot revive. Reverse the external
and proxy changes together, keeping the data overlay and credentials intact.
The [retention policy](https://cloudnative-pg.io/docs/1.30/declarative_database_management/)
keeps the database if its Kubernetes resource is removed. On physical restore
also isolate restored Data Broker sessions and provision fresh signing and
cookie secrets before re-exposure. Require new sign-in and test revocation.
Do not reset credentials on ordinary restarts.

## Native MCP authorization

Native authorization reuses website sign-in for explicit client consent, then
issues resource-bound opaque credentials. It does not mint Google tokens.
The normal source paths support both legacy SSE and Streamable HTTP. Preserve
public discovery and authenticate every transport path.

## Protocol and isolation

Discovery advertises the public Labiraus issuer, `mcp` scope, S256 PKCE and public-client registration. Registration accepts HTTPS redirects or numerical loopback HTTP callbacks. HTTPS addresses match exactly. Loopback callbacks may vary only their port. Registration is bounded to thirty clients per minute and 1,000 retained clients across replicas. Unapproved registrations expire after one hour. Approved client IDs remain stable. Client names and return addresses are displayed before consent, with escaped HTML and framing disabled.

Consent runs at `/api/mcp-oauth/authorize` behind the existing browser proxy. Only that exact mesh principal may reach it. Approval requires a registered user, same-origin POST and a separate secure, HTTP-only CSRF cookie bound to the pending request and user. Codes expire in two minutes and redeem atomically against client, redirect, resource and PKCE challenge. Access tokens last fifteen minutes. Rotating refresh tokens retain the family's original seven-day expiry. Reuse of a spent refresh token revokes all descendants. The Labiraus grant tables store only credential hashes. Treat the separate Pomerium Data Broker database and its backups as sensitive session data. Removing a registered user cascades its pending grants and tokens. Adding the same email again does not resurrect old credentials.

The consent document uses `Referrer-Policy: same-origin`: `no-referrer` would turn a browser form POST's Origin into `null`, which must remain refused. Off-site callbacks receive no referrer. Its CSP permits the form's own origin and the already validated callback origin so Chromium can follow the consent redirect; codes remain bound to the complete registered URI. External CI exercises both decisions and callback delivery using real Chromium on owned loopback endpoints, alongside null/foreign Origin refusal.

The gateway's `mcp-oauth` provider checks tokens through `/api/mcp-oauth/check`. Only the exact gateway and MCP service principals may reach that endpoint. MCP independently validates the original credential there too, so a forwarded identity or an edge path-matching discrepancy cannot authenticate a caller. It fails closed on errors and forwards only the validated email/user headers. Application registered-user validation remains in place. External independently validates browser cookies at the selected proxy’s private `/oauth2/auth` endpoint. Caller identity headers never substitute for either validation. The gateway exposes authorization metadata, registration, token exchange and revocation. Consent stays on the authenticated `/api` route. Pomerium mode adds one browser completion endpoint.

`mcp_oauth_runtime` is a separate non-owner login with no inheritance, elevated database privileges, canon access or user-registry writes. It can read registered users, operate its own credential tables and read its schema version. External refuses startup with the wrong role or schema. Neither startup nor Helm installs SQL.

The new external ALLOW policy preserves existing non-OAuth paths, whose existing NetworkPolicies and Worldbuilder DENY boundaries still apply. Consent has an explicit browser-proxy allowance. Without these rules, adding the first ALLOW policy would silently deny the website and retained service APIs.

## Activation order

1. Pass `WORLDBUILDER_TEST_TRANSPORT=exec bash scripts/worldbuilder/test-postgres.sh` when local Docker forwarding requires the existing exec bridge. The owned fixture covers protocol bindings, consent refusal, replay/concurrency, expiry, revocation, replacement and role isolation. Run MCP/app tests and the composed manifest/API-server gate too.
2. Rehearse `sql/mcp/001_up.sql` and `sql/mcp/grants.sql` on an isolated production restore. Compare existing table, role and function fingerprints; only the intended registry SELECT/USAGE grants should change. Take a fresh production recovery point before applying the additive migration.
3. Provision a distinct CNPG basic-auth Secret and enable `nativeOAuthRole` in the PostgreSQL chart. Its `passwordSecret` supplies the `mcp_oauth_runtime` login. Preserve the closed Worldbuilder owner and existing runtime identities. Apply schema/grants explicitly as the database operator.
4. Create an indirect external Secret containing only `MCP_OAUTH_DATABASE_URL`, with the dedicated role and TLS required. Publish external's `nativeOAuth.enabled`, `databaseSecret`, exact `browserPrincipal` and observed gateway/proxy settings. Native MCP remains on its existing provider during this stage.
5. Verify public metadata/registration, browser-proxy-only consent, gateway/MCP-only token checks and private cookie validation. Check effective Istio providers after both child and parent charts reconcile; the parent replaces provider lists. There is only one selected CUSTOM provider on the observed gateway, so switch the existing MCP policy rather than adding competing providers.
6. Publish MCP's `nativeOAuth.enabled` with the same canonical host and a verified immutable app artifact. All Streamable HTTP and legacy transport paths retain edge checks. Observe anonymous, forged-header, invalid/expired-token and unavailable-authority refusals.
7. Run `codex mcp login homelab-mcp` in the user's actual configured client. Complete the displayed browser consent, then verify initialize, tool listing and a real document read. Keep Worldbuilder delegation separately gated. Native access does not grant human review, publication or administration.

Never write tokens or connection passwords into Git, logs, command arguments or chat. CLI authentication may need its ordinary local credential store; use the user's existing connection rather than replacing their client configuration with a fixture.

## Restart, restore and revocation

Observe parent and child Flux values together during a provider switch; prevent an
older in-flight parent build from restoring an old child pin, and resume normal
reconciliation when published values agree. Temporary recovery patches must converge
to committed inputs. Dated native-login acceptance is in [status](status.md).

A repeated consent POST after a successful redirect may return 403. Check client
completion and timestamped status-only logs before treating a stale browser error
as a failed grant. Never expose callback codes or tokens. A CLI login and an existing
conversation's MCP connection are separate clients and need independent checks.
Public validators must expect the selected native issuer/endpoints and S256 PKCE,
not the legacy Google discovery contract.

Ordinary service replacement retains valid credentials in the shared store. Database restoration is different: a backup can precede a revocation. Before exposing a restored authorization store, apply `sql/mcp/revoke-after-restore.sql` to clear pending requests/codes and revoke all token families, then require fresh browser consent. Preserve approved client identities. Do not automatically perform this reset on ordinary startup.

The standard revocation endpoint accepts a token bound to its client and revokes its family. An operator may revoke families by registered email through the dedicated schema when a client or device is lost. No raw token is needed for an operator-side revocation. Retain the website's existing Google session and registered-user controls.

The protocol follows the [MCP authorization specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization), [OpenAI client authentication contract](https://developers.openai.com/plugins/build/auth) and [Codex configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli). Gateway failure behavior uses the explicit [Istio external authorization settings](https://istio.io/latest/docs/reference/config/istio.mesh.v1alpha1/#MeshConfig-ExtensionProvider-EnvoyExternalAuthorizationHttpProvider).

## Legacy edge compatibility

When the selected edge provider checks the OAuth proxy directly, its
`pathPrefix: /oauth2/auth?` deliberately prevents Envoy's appended transport path
from changing the auth-only endpoint into `/oauth2/auth/mcp`. Native OAuth instead
uses the configured local check endpoint. Inspect the effective provider before
changing either path. Anonymous, forged-header, expired-token and unavailable-
authority refusal must hold on every exposed transport.
