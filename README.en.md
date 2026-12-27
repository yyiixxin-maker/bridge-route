# BridgeRoute

[Try the simulator](https://yyiixxin-maker.github.io/bridge-route/) · [中文](README.md) · [500 reproducible cases](benchmarks.csv)

Close a bridge, change van capacity, move a delivery, then replay the schedule. A Rust solver powers both a command-line application and a standalone WebAssembly page. TypeScript draws the routes over a fictional river city, entirely offline. The interface and scenario labels are in Chinese.

[![Three vehicle tours and their service timelines](docs/preview.png)](https://yyiixxin-maker.github.io/bridge-route/)

## Try a counterexample

In [case 007](https://yyiixxin-maker.github.io/bridge-route/?scene=counterexample), nearest-neighbor dispatch serves 5 stops in 21.6 km. Local search serves 6 in 22.2 km. The exact reference serves 7 in 22.8 km. Our lexicographic objective minimizes missed stops first, then travel distance, then active vehicles. The shortest incomplete schedule would be a poor choice.

On the [morning run](https://yyiixxin-maker.github.io/bridge-route/), both methods deliver to all 18 stops. Distance drops from 34.8 to 31.8 km. These are simulated results on a fixed grid with three optional crossings.

## Reproduce

Open the local copy of `docs/index.html` directly. For the CLI, use stable Rust. A single JSON scenario goes in and a report containing explicit street paths, arrival times, service intervals and unassigned stops comes out.

```bash
cargo run --locked --release -- scenarios/tiny.json
cargo test --locked
```

Rebuild the browser bundle using Node.js 24 and compare it to the native binary.

```bash
rustup target add wasm32-unknown-unknown
npm ci
npm run build
npm test
```

For up to eight customers the application enumerates feasible tours and partitions disjoint subsets across vehicles. A separate [Python implementation](tools/benchmark.py) formulates an arc-flow model with Google OR-Tools. Run the following with Python 3.13 to verify all 500 seeded cases.

```bash
cargo build --locked --release
python -m pip install ortools==9.15.6755
python tools/benchmark.py --cases 500 --verify --csv results.csv
```

The exact objective agreed with CP-SAT in 500/500 cases. The heuristic reached the same three objectives in 434/500, including 348/400 cases outside the initial development set. These numbers are specific to the generator. Time windows constrain service start, every route must return before or at shift end, and each vehicle makes at most one trip. There is no optimality guarantee above eight stops or claim about real traffic.

[MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.txt)
