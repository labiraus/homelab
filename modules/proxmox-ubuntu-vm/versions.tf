terraform {
  required_version = ">= 1.17.0"

  required_providers {
    null = {
      source  = "hashicorp/null"
      version = "= 3.3.2"
    }
    proxmox = {
      source  = "bpg/proxmox"
      version = "= 0.118.1"
    }
  }
}

