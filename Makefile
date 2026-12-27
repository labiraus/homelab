TF ?= ./bin/tf
COMPONENT ?=
LAYER ?=
OVERLAYS ?=
TF_ARGS ?=
SSH_CA_KEY ?= $(HOME)/.ssh/ssh_user_ca
SSH_KEY_PUB ?= .devcontainer/ssh/id_ed25519.pub
SSH_CERT_ID ?= oliver@homelab
SSH_CERT_PRINCIPALS ?= oliver,ubuntu,root
SSH_CERT_VALIDITY ?= +30d

.PHONY: plan apply destroy plan-destroy refresh-kubeconfig refresh-ssh refresh-postgres-env refresh-ansible-secrets bootstrap-svartalfheim-storage postgres-refresh postgres ragas-chunking-eval document-platform-checks minio-host-checks vllm-gateway-smoke ansible-minio-host ansible-minio-state ansible-minecraft-vm ansible-kubernetes-worker

RAGAS_CASES ?= evals/ragas/chunking_cases.jsonl
RAGAS_ARGS ?=

check-vars:
	@if [ -z "$(COMPONENT)" ] || [ -z "$(LAYER)" ]; then \
		echo "Usage: make <plan|apply|destroy|plan-destroy> COMPONENT=<name> LAYER=<name> [OVERLAYS=\"layer1 layer2\"] [TF_ARGS=\"...\"]"; \
		exit 1; \
	fi

plan: check-vars
	$(TF) plan $(COMPONENT) $(LAYER) $(OVERLAYS) -- $(TF_ARGS)

apply: check-vars
	$(TF) apply $(COMPONENT) $(LAYER) $(OVERLAYS) -- $(TF_ARGS)

destroy: check-vars
	$(TF) destroy $(COMPONENT) $(LAYER) $(OVERLAYS) -- $(TF_ARGS)

plan-destroy: check-vars
	$(TF) plan $(COMPONENT) $(LAYER) $(OVERLAYS) -- -destroy $(TF_ARGS)

refresh-kubeconfig:
	@./scripts/refresh-kubeconfig.sh

refresh-ssh:
	@set -e; \
	if ! command -v ssh-keygen >/dev/null 2>&1; then \
		echo "Error: ssh-keygen is required to refresh the SSH certificate." >&2; \
		exit 1; \
	fi; \
	if [ ! -f "$(SSH_CA_KEY)" ]; then \
		echo "Error: SSH CA key not found at $(SSH_CA_KEY)." >&2; \
		exit 1; \
	fi; \
	if [ ! -f "$(SSH_KEY_PUB)" ]; then \
		echo "Error: SSH public key not found at $(SSH_KEY_PUB)." >&2; \
		exit 1; \
	fi; \
	ssh-keygen -s "$(SSH_CA_KEY)" \
		-I "$(SSH_CERT_ID)" \
		-n "$(SSH_CERT_PRINCIPALS)" \
		-V "$(SSH_CERT_VALIDITY)" \
		"$(SSH_KEY_PUB)"; \
	echo "Refreshed SSH certificate for $(SSH_KEY_PUB) with validity $(SSH_CERT_VALIDITY)."

refresh-postgres-env:
	@bash ./scripts/postgres-local.sh refresh

postgres-refresh: refresh-postgres-env

refresh-ansible-secrets:
	@./scripts/ansible-fetch-secrets.sh

bootstrap-svartalfheim-storage:
	@bash ./scripts/bootstrap-svartalfheim-storage.sh

postgres:
	@bash ./scripts/postgres-local.sh session

ragas-chunking-eval:
	@python3 evals/ragas/chunking_eval.py --cases "$(RAGAS_CASES)" $(RAGAS_ARGS)

document-platform-checks:
	@bash ./scripts/document-platform-checks.sh

minio-host-checks:
	@bash ./scripts/minio-host-checks.sh

vllm-gateway-smoke:
	@bash ./scripts/vllm-gateway-smoke.sh

ansible-minio-host:
	@ANSIBLE_FETCH_MINIO_SECRETS=1 bash ./scripts/ansible-run-playbook.sh -i ansible/inventory/hosts.ini ansible/playbooks/minio-external-pi-host.yml

ansible-minio-state:
	@ANSIBLE_FETCH_MINIO_SECRETS=1 bash ./scripts/ansible-run-playbook.sh -i ansible/inventory/hosts.ini ansible/playbooks/minio-external-pi.yml

.PHONY: ansible-seaweedfs-host
ansible-seaweedfs-host:
	@ANSIBLE_FETCH_MINIO_SECRETS=0 bash ./scripts/ansible-run-playbook.sh -i ansible/inventory/hosts.ini ansible/playbooks/seaweedfs-external-pi-host.yml

ansible-minecraft-vm:
	@ANSIBLE_FETCH_MINIO_SECRETS=0 ./scripts/ansible-run-playbook.sh -i ansible/inventory/hosts.ini ansible/playbooks/minecraft-vm.yml

ansible-kubernetes-worker:
	@set -e; \
	args="-i ansible/inventory/hosts.ini ansible/playbooks/kubernetes-terraform-node.yml"; \
	if [ -n "$(LIMIT)" ]; then \
		args="$$args --limit $(LIMIT)"; \
	fi; \
	ANSIBLE_FETCH_MINIO_SECRETS=0 ./scripts/ansible-run-playbook.sh $$args
