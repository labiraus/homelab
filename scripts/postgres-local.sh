#!/usr/bin/env bash
# Use a fresh CNPG bootstrap credential without modifying the workspace env.
set +x
set -euo pipefail
umask 077

mode=${1:-}
case "$mode" in
    session) command -v psql >/dev/null || { echo "psql is required" >&2; exit 1; } ;;
    refresh)
        root=$(cd "$(dirname "$0")/.." && pwd -P)
        state=$(realpath -m -- "${HOME:?}/.local/state/homelab")
        if [[ "$state" == "$root" || "$state" == "$root/"* ]]; then
            echo "Refusing to store PostgreSQL credentials in the checkout" >&2
            exit 1
        fi
        mkdir -p -- "$state"
        ;;
    *) echo "Usage: bash scripts/postgres-local.sh session|refresh" >&2; exit 2 ;;
esac

# Fetch both fields from one Secret version. Never evaluate environment files
# or pass credentials in a process argument.
encoded=$(kubectl -n data get secret app-db-bootstrap -o 'jsonpath={.data.username}{"\n"}{.data.password}')
[[ "$encoded" == *$'\n'* ]] || { echo "Missing PostgreSQL credentials" >&2; exit 1; }
user=$(base64 --decode <<< "${encoded%%$'\n'*}")
password=$(base64 --decode <<< "${encoded#*$'\n'}")
unset encoded
[[ -n "$user" && -n "$password" ]] || { echo "Empty PostgreSQL credentials" >&2; exit 1; }

if [[ "$mode" == refresh ]]; then
    tmp=$(mktemp "$state/.postgres.XXXXXXXX")
    trap 'rm -f -- "$tmp"' EXIT
    {
        printf 'DB_HOST=127.0.0.1\nDB_PORT=15432\nDB_NAME=app\n'
        printf 'DB_USER=%q\nDB_PASS=%q\n' "$user" "$password"
    } > "$tmp"
    mv -fT -- "$tmp" "$state/postgres.env"
    echo 'Updated ~/.local/state/homelab/postgres.env. Load in Bash with: source ~/.local/state/homelab/postgres.env'
    exit 0
fi

log=$(mktemp)
forward=''
cleanup() {
    if [[ -n "$forward" ]]; then
        kill "$forward" 2>/dev/null || true
        wait "$forward" 2>/dev/null || true
    fi
    rm -f -- "$log"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
kubectl -n data port-forward --address 127.0.0.1 svc/app-db-rw 15432:5432 >"$log" 2>&1 &
forward=$!
for _ in {1..100}; do
    if ! kill -0 "$forward" 2>/dev/null; then break; fi
    if grep -q '^Forwarding from 127.0.0.1:15432 -> 5432' "$log"; then
        PGPASSWORD="$password" psql -h 127.0.0.1 -p 15432 -U "$user" -d app
        exit 0
    fi
    sleep 0.2
done
cat "$log" >&2
echo "PostgreSQL port-forward unavailable" >&2
exit 1
