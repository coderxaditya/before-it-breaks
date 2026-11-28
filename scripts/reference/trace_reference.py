"""Independent reference tracer for the PS-04 rules (Python, stdlib only).

Written separately from the TypeScript engine, with a different algorithm (label-correcting
relaxation instead of best-first search), so the two can check each other. It produces the
(component, risk) pairs for every practice change; the engine test suite must match them.

Usage: python3 -I scripts/reference/trace_reference.py data/normalized/dataset.json > packages/engine/test/fixtures/practice-reference.json
"""
import json
import sys
from collections import defaultdict

STRENGTH_ORDER = {"Uncertain": 0, "Degraded": 1, "High": 2}  # higher = stronger
FIRST_HOP = {
    "Unavailable": {"API", "Data", "Event", "Auth"},
    "API incompatible": {"API"},
    "Data incompatible": {"Data"},
    "Event incompatible": {"Event"},
    "Auth incompatible": {"Auth"},
    "Schema incompatible": {"Data", "Event"},
}


def edge_risk(strength, evidence):
    if strength == "Unknown" or evidence == "Inferred":
        return "Uncertain"
    return "High" if strength == "Hard" else "Degraded"


def trace(consumers, root, change_type):
    best = {}
    work = []
    for consumer, contract, strength, evidence in consumers[root]:
        if consumer != root and contract in FIRST_HOP[change_type]:
            work.append((consumer, edge_risk(strength, evidence), (root, consumer)))
    while work:
        node, risk, path = work.pop()
        if node in best and STRENGTH_ORDER[best[node]] >= STRENGTH_ORDER[risk]:
            continue
        best[node] = risk
        for consumer, _contract, strength, evidence in consumers[node]:
            if consumer in path:
                continue  # never revisit a component on this path
            step = edge_risk(strength, evidence)
            weaker = min(risk, step, key=STRENGTH_ORDER.get)
            work.append((consumer, weaker, path + (consumer,)))
    return best


def main():
    with open(sys.argv[1]) as f:
        data = json.load(f)
    consumers = defaultdict(list)
    for d in data["dependencies"]:
        consumers[d["providerId"]].append((d["consumerId"], d["contractType"], d["strength"], d["evidence"]))
    out = {}
    for change in data["changes"]:
        best = trace(consumers, change["componentId"], change["changeType"])
        out[change["id"]] = [{"componentId": c, "risk": r} for c, r in sorted(best.items())]
    json.dump(out, sys.stdout, indent=2)
    sys.stdout.write("\n")


main()
