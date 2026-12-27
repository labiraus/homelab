#!/usr/bin/env bash
# No published ports, host mounts, .env, kubeconfig, production DSNs or IdP credentials.
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
work=$(mktemp -d)
pg=
browser=
proxy=
cleanup() {
  for id in "$browser" "$proxy" "$pg"; do
    if [[ -n $id ]]; then docker rm -fv "$id" >/dev/null; fi
  done
  rm -rf "$work"
}
trap cleanup EXIT
python3 scripts/validation/pomerium/render.py "$work"
pg_image=postgres@sha256:f9a7b9ebf6f56201f949db745e47bc423c0f0f8294bafe991cc10bf74b029657
browser_image=mcr.microsoft.com/playwright@sha256:2f05f8a734509a7b3f26a912639488ee08f58a7b292d14d62271bcff9038768f # v1.64.1-noble
test -f apps/ui/node_modules/playwright/package.json || { echo 'Install apps/ui dependencies first' >&2; exit 1; }
(cd apps/external && CGO_ENABLED=0 GOOS=linux go test -mod=readonly -c -o "$work/external.test" .)
pg=$(docker run -d --network none --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD=fixture "$pg_image" bash -ec '
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost -addext subjectAltName=IP:127.0.0.1 \
    -keyout /tmp/server.key -out /tmp/server.crt 2>/dev/null
  chown postgres:postgres /tmp/server.key
  chmod 600 /tmp/server.key
  exec docker-entrypoint.sh postgres -c ssl=on -c ssl_key_file=/tmp/server.key -c ssl_cert_file=/tmp/server.crt')
for _ in {1..45}; do
  if docker exec "$pg" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
cat > "$work/init.sql" <<'SQL'
CREATE ROLE pomerium LOGIN PASSWORD 'fixture' NOINHERIT;
CREATE DATABASE pomerium OWNER pomerium;
REVOKE ALL ON DATABASE pomerium FROM PUBLIC;
\connect pomerium
REVOKE ALL ON SCHEMA public FROM PUBLIC;
CREATE ROLE mcp_oauth_runtime LOGIN PASSWORD 'fixture' NOINHERIT;
CREATE DATABASE mcp_oauth_test;
\connect mcp_oauth_test
CREATE SCHEMA auth;
CREATE TABLE auth.users(email text PRIMARY KEY);
INSERT INTO auth.users VALUES ('reader@example.invalid');
SQL
cat sql/mcp/001_up.sql sql/mcp/grants.sql >> "$work/init.sql"
docker cp "$work/init.sql" "$pg:/tmp/init.sql"
docker exec "$pg" psql -Xq -U postgres -v ON_ERROR_STOP=1 -f /tmp/init.sql
cat > "$work/fixture.env" <<ENV
SHARED_SECRET=$(openssl rand -base64 32)
COOKIE_SECRET=$(openssl rand -base64 32)
IDP_CLIENT_ID=fixture
IDP_CLIENT_SECRET=fixture
DATABROKER_STORAGE_CONNECTION_STRING=postgresql://pomerium:fixture@127.0.0.1:5432/pomerium?sslmode=verify-full&sslrootcert=/ca.crt
ENV
proxy=$(docker create --network "container:$pg" --env-file "$work/fixture.env" "$(cat "$work/image")" --config /config.yaml)
docker cp "$pg:/tmp/server.crt" "$work/ca.crt"
docker cp "$work/ca.crt" "$proxy:/ca.crt"
docker cp "$work/config.yaml" "$proxy:/config.yaml"
browser=$(docker create --network "container:$pg" --shm-size 512m -e POMERIUM_ISOLATED_FIXTURE=1 "$browser_image" /external.test -test.run '^TestPomerium$' -test.timeout 110s -test.v)
docker cp "$work/external.test" "$browser:/external.test"
docker cp scripts/validation/pomerium/browser.cjs "$browser:/browser.cjs"
tar -C apps/ui -cf - node_modules/playwright node_modules/playwright-core | docker cp - "$browser:/"
docker start "$browser" "$proxy" >/dev/null
for _ in {1..75}; do
  if docker logs "$browser" 2>&1 | grep -q '^READY for proxy restart'; then
    docker restart --time 5 "$proxy" >/dev/null
    touch "$work/restarted"
    docker cp "$work/restarted" "$browser:/restarted"
    break
  fi
  [[ $(docker inspect -f '{{.State.Running}}' "$browser") == true ]] || break
  sleep 1
done
status=$(timeout 125 docker wait "$browser")
docker logs "$browser" > "$work/result" 2>&1
cat "$work/result"
test "$status" = 0
grep -q '^PASS Pomerium login' "$work/result"
# The data broker must have migrated its own database under its own login.
docker exec "$pg" psql -XAt -U postgres -d pomerium -c "SELECT EXISTS(SELECT 1 FROM pg_tables WHERE schemaname='pomerium' AND tableowner='pomerium')" | grep -qx t
echo 'PASS PostgreSQL Data Broker storage'
