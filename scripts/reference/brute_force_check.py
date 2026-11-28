"""Exhaustive check of the engine against every simple path (Python, stdlib only).

For each change it enumerates *all* simple paths from the changed component (first hop filtered
by R2), takes the strongest path risk per component (R5) and the fewest hops at that risk, and
compares them with the engine's output. Feasible here because the graph is small.

Usage:
  pnpm analyze --input data/samples/all-possible-changes.csv --out /tmp/all.json
  python3 -I scripts/reference/brute_force_check.py data/normalized/dataset.json /tmp/all.json
"""
import json
import sys
from collections import defaultdict

RANK = {"Uncertain": 0, "Degraded": 1, "High": 2}
FIRST_HOP = {
    "Unavailable": {"API", "Data", "Event", "Auth"},
    "API incompatible": {"API"},
    "Data incompatible": {"Data"},
    "Event incompatible": {"Event"},
    "Auth incompatible": {"Auth"},
    "Schema incompatible": {"Data", "Event"},
}


def edge_risk(e):
    if e["strength"] == "Unknown" or e["evidence"] == "Inferred":
        return "Uncertain"
    return "High" if e["strength"] == "Hard" else "Degraded"


def main():
    data = json.load(open(sys.argv[1]))
    outcomes = json.load(open(sys.argv[2]))
    consumers = defaultdict(list)
    for e in data["dependencies"]:
        consumers[e["providerId"]].append(e)

    label_errors = depth_errors = direct_errors = pairs = 0
    for outcome in outcomes:
        change = outcome["change"]
        root = change["componentId"]
        best = {}

        def walk(node, risk, path):
            for e in consumers[node]:
                c = e["consumerId"]
                if c in path or (len(path) == 1 and e["contractType"] not in FIRST_HOP[change["changeType"]]):
                    continue
                r = min(risk, RANK[edge_risk(e)])
                hops = len(path)
                if c not in best or r > best[c][0] or (r == best[c][0] and hops < best[c][1]):
                    best[c] = (r, hops)
                walk(c, r, path | {c})

        walk(root, RANK["High"], {root})
        direct = {e["consumerId"] for e in consumers[root] if e["contractType"] in FIRST_HOP[change["changeType"]]} - {root}
        got = {r["componentId"]: r for r in outcome["results"]}
        pairs += len(got)
        if set(got) != set(best):
            label_errors += 1
            print("component set differs:", change, sorted(set(got) ^ set(best)))
            continue
        for cid, r in got.items():
            if RANK[r["risk"]] != best[cid][0]:
                label_errors += 1
                print("label differs:", change["id"], cid, r["risk"])
            if r["depth"] != best[cid][1]:
                depth_errors += 1
                print("depth not minimal:", change["id"], cid, r["depth"], "min", best[cid][1])
            if r["direct"] != (cid in direct):
                direct_errors += 1
                print("direct flag differs:", change["id"], cid)

    print(f"{len(outcomes)} changes, {pairs} pairs: label errors {label_errors}, "
          f"non-minimal depths {depth_errors}, direct-flag errors {direct_errors}")
    sys.exit(1 if label_errors or depth_errors or direct_errors else 0)


main()
