"""Read-only Longhorn RWO checks between worker drains on the home cluster."""
import argparse
import json
import subprocess
import sys

DRIVER = "driver.longhorn.io"


def get(resource, *args):
    return json.loads(subprocess.check_output([
        "kubectl", "--request-timeout=15s", "get", resource, *args, "-o", "json",
    ]))["items"]


def live(obj):
    return not obj["metadata"].get("deletionTimestamp")


def check_claim(pv, volume, attachments, engines, replicas, ready, offline):
    spec, status = volume["spec"], volume["status"]
    expected = spec["numberOfReplicas"]
    if (not live(pv) or not live(volume) or pv["status"]["phase"] != "Bound"
            or pv["spec"]["accessModes"] != ["ReadWriteOnce"] or expected < 2):
        return "need a bound RWO volume with at least two configured replicas"
    if spec.get("migrationNodeID") or status.get("currentMigrationNodeID"):
        return "volume migration pending"
    if len(engines) != 1 or not live(engines[0]) or not engines[0]["spec"]["active"]:
        return "expected one active engine"
    engine = engines[0]
    state = engine["status"]
    modes = state.get("replicaModeMap") or {}
    rebuilding = [str(x["progress"]) + "%" for x in (state.get("rebuildStatus") or {}).values()
                  if x["state"] == "in_progress"]
    node = status["currentNodeID"]
    if offline:
        if (attachments or node or spec["nodeID"] or status["state"] != "detached"
                or engine["spec"]["nodeID"] or modes or rebuilding
                or state["currentState"] != "stopped" or status["robustness"] != "unknown"):
            return "expected a detached volume with a stopped engine and no attachment"
    else:
        if status["state"] != "attached":
            return "unexpected volume state " + status["state"]
        if (len(attachments) != 1 or not live(attachments[0]) or not attachments[0]["status"]["attached"]
                or attachments[0]["spec"]["nodeName"] != node or node not in ready
                or spec["nodeID"] != node or engine["spec"]["nodeID"] != node or state["currentState"] != "running"):
            return "CSI attachment, volume and running engine must agree on a ready node"

    hosts = set()
    for replica in replicas:
        r = replica["spec"]
        host = r["nodeID"]
        if (live(replica) and r["active"] and r["healthyAt"] and not r["failedAt"]
                and host in ready and r["engineName"] == engine["metadata"]["name"]
                and replica["status"]["currentState"] == ("stopped" if offline else "running")
                and (offline or modes.get(replica["metadata"]["name"]) == "RW")):
            hosts.add(host)
    if offline:
        if len(hosts) != expected:
            return f"detached, healthy replica history on {len(hosts)}/{expected} distinct ready nodes"
    elif (status["robustness"] != "healthy" or rebuilding or len(hosts) != expected
          or len(modes) != expected or set(modes.values()) != {"RW"}):
        detail = ", rebuilding " + ", ".join(rebuilding) if rebuilding else ""
        return f"{status['robustness']}, RW on {len(hosts)}/{expected} distinct ready nodes{detail}"


def problems(pvs, attachments, nodes, volumes, engines, replicas, detached):
    ready = {n["metadata"]["name"] for n in nodes if live(n) and any(
        c["type"] == "Ready" and c["status"] == "True" for c in n["status"]["conditions"])}
    remaining = {v["metadata"]["name"]: v for v in volumes}
    allowed = set(detached)
    if not remaining:
        yield "no Longhorn volumes found"
    for pv in pvs:
        spec = pv["spec"]
        if spec.get("csi", {}).get("driver") != DRIVER:
            continue
        handle = spec["csi"]["volumeHandle"]
        volume = remaining.pop(handle, None)
        if not volume or not spec.get("claimRef"):
            yield f"{handle} missing claim or unique Longhorn volume"
            continue
        claim = spec["claimRef"]["namespace"] + "/" + spec["claimRef"]["name"]
        issue = check_claim(
            pv, volume,
            [a for a in attachments if a["spec"]["attacher"] == DRIVER
             and a["spec"]["source"].get("persistentVolumeName") == pv["metadata"]["name"]],
            [e for e in engines if e["spec"]["volumeName"] == handle],
            [r for r in replicas if r["spec"]["volumeName"] == handle],
            ready, claim in allowed,
        )
        allowed.discard(claim)
        if issue:
            yield f"{claim} {issue}"
    for missing in sorted(allowed):
        yield f"{missing} expected detached claim missing"
    for extra in sorted(remaining):
        yield f"{extra} no corresponding persistent volume"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--detached", action="append", default=[], metavar="NAMESPACE/CLAIM",
                        help="expect this specific claim to be offline (repeat per claim)")
    args = parser.parse_args()
    pvs = get("pv")
    attachments = get("volumeattachments.storage.k8s.io")
    nodes, volumes, engines, replicas = [
        get(kind + ".longhorn.io", "-n", "longhorn-system")
        for kind in ("nodes", "volumes", "engines", "replicas")
    ]
    issues = list(problems(pvs, attachments, nodes, volumes, engines, replicas, args.detached))
    if issues:
        print(*issues, sep="\n", file=sys.stderr)
        return 1
    offline = len(set(args.detached))
    print(f"Verified {len(volumes) - offline} attached Longhorn volumes and {offline} expected offline claims.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
