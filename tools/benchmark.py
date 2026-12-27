"""Fixed, portable benchmark. Optionally re-solve each small case with OR-Tools CP-SAT."""

from __future__ import annotations

import argparse
import csv
import heapq
import json
import os
import subprocess
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BINARY = "bridge-route.exe" if os.name == "nt" else "bridge-route"
BRIDGES = {2: "north", 6: "central", 11: "south"}
Key = tuple[int, int, int]


def generate(seed: int) -> dict:
    # An explicitly specified LCG makes the fixtures independent of Python's random API.
    state = seed

    def draw(n: int) -> int:
        nonlocal state
        state = (1664525 * state + 1013904223) & 0xFFFFFFFF
        return (state >> 8) % n

    depot = (8, 6)
    occupied = {depot}
    stops = []
    for number in range(1, 9):
        point = (draw(20), draw(14))
        while point in occupied:
            point = (draw(20), draw(14))
        occupied.add(point)
        opens = draw(31)
        stops.append(
            {
                "id": number,
                "name": f"站点 {number:02d}",
                "at": {"x": point[0], "y": point[1]},
                "load": 1 + draw(4),
                "open": opens,
                "close": opens + 10 + draw(36),
            }
        )
    return {
        "name": f"对照样例 {seed:03d}",
        "depot": {"x": depot[0], "y": depot[1]},
        "fleet": 2 + draw(2),
        "capacity": 7 + draw(5),
        "end": 55 + draw(36),
        "service": 2 + draw(4),
        "closed": [[], ["central"], ["north"], ["south"]][draw(4)],
        "stops": stops,
    }


def node(p: dict) -> tuple[int, int]:
    return p["x"], p["y"]


def graph(s: dict) -> dict:
    """Independently rebuild the undirected street specification."""
    edges = {}
    for x in range(20):
        for y in range(14):
            if x < 19:
                cut = (x == 4 and 7 <= y <= 10) or (x == 15 and 2 <= y <= 4)
                if x == 9:
                    cut = y not in BRIDGES or BRIDGES[y] in s["closed"]
                if not cut:
                    edges[((x, y), (x + 1, y))] = 3 if x == 9 else 1
            if y < 13 and not (y == 4 and 2 <= x <= 5 or y == 9 and 13 <= x <= 17):
                edges[((x, y), (x, y + 1))] = 1
    return edges


def times(s: dict) -> list[list[int]]:
    arcs = graph(s)
    neighbors = {}
    for (a, b), minutes in arcs.items():
        neighbors.setdefault(a, []).append((b, minutes))
        neighbors.setdefault(b, []).append((a, minutes))
    nodes = [node(s["depot"])] + [node(stop["at"]) for stop in s["stops"]]
    matrix = []
    for source in nodes:
        d = {source: 0}
        todo = [(0, source)]
        while todo:
            current, pos = heapq.heappop(todo)
            if current != d[pos]:
                continue
            for other, weight in neighbors.get(pos, []):
                new = current + weight
                if new < d.get(other, 10**6):
                    d[other] = new
                    heapq.heappush(todo, (new, other))
        matrix.append([d.get(dest, 10**6) for dest in nodes])
    return matrix


def cp_sat(s: dict) -> Key:
    """Arc flow formulation independent of the Rust tour partitioning algorithm."""
    from ortools.sat.python import cp_model

    dist = times(s)
    model = cp_model.CpModel()
    count = len(s["stops"])
    nodes = range(count + 1)
    arcs = {
        (i, j): model.new_bool_var(f"arc_{i}_{j}")
        for i in nodes
        for j in nodes
        if i != j and dist[i][j] <= s["end"]
    }
    chosen = [model.new_bool_var(f"chosen_{i}") for i in range(count)]
    starts = [0]
    loads = [0]
    for j, stop in enumerate(s["stops"], 1):
        starts.append(model.new_int_var(stop["open"], stop["close"], f"start_{j}"))
        loads.append(model.new_int_var(0, s["capacity"], f"load_{j}"))
        model.add(sum(edge for (_, b), edge in arcs.items() if b == j) == chosen[j - 1])
        model.add(sum(edge for (a, _), edge in arcs.items() if a == j) == chosen[j - 1])
    used = sum(edge for (a, _), edge in arcs.items() if a == 0)
    model.add(used == sum(edge for (_, b), edge in arcs.items() if b == 0))
    model.add(used <= s["fleet"])
    for (i, j), edge in arcs.items():
        arrival = starts[i] + (s["service"] if i else 0) + dist[i][j]
        if j:
            # Positive demand and service time independently rule out depot-free cycles.
            model.add(starts[j] >= arrival).only_enforce_if(edge)
            model.add(loads[j] >= loads[i] + s["stops"][j - 1]["load"]).only_enforce_if(
                edge
            )
        else:
            model.add(arrival <= s["end"]).only_enforce_if(edge)
    travel = sum(dist[i][j] * edge for (i, j), edge in arcs.items())
    missed = count - sum(chosen)
    # Every tour returns within end minutes, so total drive <= fleet * end.
    model.minimize(
        (missed * (s["fleet"] * s["end"] + 1) + travel) * (s["fleet"] + 1) + used
    )
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.max_time_in_seconds = 30
    status = solver.solve(model)
    if status != cp_model.OPTIMAL:
        raise RuntimeError(
            f"CP-SAT did not establish optimality ({solver.status_name(status)})"
        )
    return solver.value(missed), solver.value(travel) * 300, solver.value(used)


def score(plan: dict) -> Key:
    return len(plan["unserved"]), plan["meters"], len(plan["routes"])


def check(s: dict, report: dict) -> None:
    """Reconstruct all legs and schedules from the independently generated road list."""
    expected = graph(s)
    assert expected == {
        (node(e["a"]), node(e["b"])): e["minutes"] for e in report["roads"]
    }
    stops = {stop["id"]: stop for stop in s["stops"]}

    def duration(path, start, end):
        points = list(map(node, path))
        assert (points[0], points[-1]) == (start, end)
        return sum(expected[tuple(sorted((a, b)))] for a, b in zip(points, points[1:]))

    for name in ("baseline", "optimized", "exact"):
        plan = report[name]
        if plan is None:
            assert name == "exact" and len(stops) > 8
            continue
        seen = set()
        meters = finish = 0
        assert len(plan["routes"]) <= s["fleet"]
        for route in plan["routes"]:
            pos = node(s["depot"])
            travel = clock = load = 0
            for v in route["visits"]:
                assert v["id"] not in seen
                seen.add(v["id"])
                stop = stops[v["id"]]
                load += stop["load"]
                leg = duration(v["path"], pos, node(stop["at"]))
                travel += leg
                assert v["arrival"] == clock + leg
                assert v["start"] == max(v["arrival"], stop["open"]) <= stop["close"]
                clock = v["start"] + s["service"]
                assert v["leave"] == clock
                pos = node(stop["at"])
            back = duration(route["return_path"], pos, node(s["depot"]))
            assert route["finish"] == clock + back <= s["end"]
            assert route["meters"] == (travel + back) * 300
            assert route["load"] == load <= s["capacity"]
            meters += route["meters"]
            finish = max(finish, route["finish"])
        assert len(seen) == plan["served"]
        assert sorted(stops.keys() - seen) == sorted(m["id"] for m in plan["unserved"])
        assert (meters, finish) == (plan["meters"], plan["finish"])


def solve(s: dict, exe: Path) -> dict:
    output = subprocess.check_output([str(exe)], input=json.dumps(s).encode())
    report = json.loads(output)
    check(s, report)
    return report


def main():
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--verify", action="store_true", help="cross-check using OR-Tools"
    )
    parser.add_argument("--cases", type=int, default=100)
    parser.add_argument("--csv", type=Path)
    parser.add_argument(
        "--exe", type=Path, default=ROOT / "target" / "release" / BINARY
    )
    args = parser.parse_args()
    rows = []
    counts = Counter()
    for seed in range(1, args.cases + 1):
        scenario = generate(seed)
        report = solve(scenario, args.exe)
        keys = [score(report[name]) for name in ("baseline", "optimized", "exact")]
        base, fast, exact = keys
        assert exact <= fast <= base, (seed, keys)
        if args.verify:
            reference = cp_sat(scenario)
            assert exact == reference, (seed, reference, exact)
            counts["cp_sat_matched"] += 1
        counts["baseline_optimal"] += base == exact
        counts["improved"] += fast < base
        counts["heuristic_optimal"] += fast == exact
        counts["same_coverage"] += fast[0] == exact[0]
        if fast[0] == exact[0]:
            counts["extra_meters"] += fast[1] - exact[1]
            counts["optimal_meters"] += exact[1]
        rows.append([seed, *base, *fast, *exact])
    print(f"{len(rows)} cases", dict(counts))
    if args.csv:
        with args.csv.open("w", newline="", encoding="utf-8") as out:
            writer = csv.writer(out, lineterminator="\n")
            writer.writerow(
                ["seed"]
                + [
                    f"{n}_{m}"
                    for n in ("baseline", "optimized", "exact")
                    for m in ("missed", "meters", "vehicles")
                ]
            )
            writer.writerows(rows)


if __name__ == "__main__":
    main()
