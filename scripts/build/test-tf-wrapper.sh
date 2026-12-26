#!/usr/bin/env bash
# Use a private checkout and fake CLI. No cloud state or credentials are needed.
set -euo pipefail
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
mkdir -p "$root"/{bin,etc/env,etc/nodes,components/fixture}
cp "$(dirname "$0")/../../bin/tf" "$root/bin/tf"
cd "$root"
touch etc/env/lab.tfvars etc/nodes/{first,second}.tfvars
cat > bin/terraform <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
grep -q "name = \"$(basename "$TF_DATA_DIR")\"" cloud.auto.tf
echo "$*" >> "$HOME/log"
if [[ "$1" == init && "$TF_DATA_DIR" == */lab-fixture-first ]]; then
  touch "$HOME/ready"
  for i in {1..200}; do
    [[ ! -f "$HOME/release" ]] || exit 0
    sleep 0.05
  done
  exit 1
fi
STUB
chmod +x bin/terraform
run_wrapper() {
  env -i HOME="$root" PATH="$root/bin:/usr/bin:/bin" TFC_ORG=fixture TF_TOKEN_app_terraform_io=fixture bash bin/tf "$@"
}
run_wrapper plan fixture first &
first=$!
for i in {1..100}; do
  [[ ! -f ready ]] || break
  sleep 0.05
done
test -f ready
if run_wrapper plan fixture second >collision.log 2>&1; then exit 1; fi
grep -q 'component lock' collision.log
touch release
wait "$first"
test ! -e components/fixture/cloud.auto.tf
grep -q '^init -upgrade=false' log
if run_wrapper destroy fixture second >refusal.log 2>&1; then exit 1; fi
grep -q 'confirm destruction' refusal.log
for arg in -destroy --destroy -destroy=true --destroy=1; do
  if run_wrapper apply fixture second -- "$arg" >refusal.log 2>&1; then exit 1; fi
  grep -q 'confirm destruction' refusal.log
done
run_wrapper plan fixture second -- -destroy
run_wrapper apply fixture second
grep -q '^apply .* -auto-approve' log
run_wrapper destroy fixture second -- -auto-approve
grep -q '^destroy .* -auto-approve' log
