# cloth-lab

Experimental deterministic cloth and textile simulation in Rust.

The repository is a proving ground for cloth-specific simulation techniques before any generally useful pieces are promoted into `physics-engine`.

## Website

The [site](https://moritzbrantner.github.io/cloth-lab/) runs the Rust solver as WebAssembly. Visitors choose a garment and a fabric, pull and pin the cloth, move an obstacle, and open their own OBJ or GLB file. A second page plays a run recorded by the native solver. The browser does not reproduce cloth simulation behavior; it draws solver state with [`three-d-renderer`](https://github.com/moritzbrantner/3d-lab).

```text
./scripts/build-wasm.sh
cd web
bun install
bun run dev
```

`bun run check` covers formatting, lint, types, unit tests and the static export. `bun run test:browser` uses the site on a desktop and a phone screen.

## Tests

`tests/properties.rs` checks the solver on seeded random meshes: against a second solver written from the papers, against a brute-force search for self collision, and for rules such as "no point ends a step inside an obstacle".

`web/test/journeys` describes what a visitor can do as a state machine. The browser tests walk through every action on every page, including back, forward and reload.

## Performance evidence

`scripts/performance.py check` counts the solver's work on named workloads and compares it with [.performance/results.json](.performance/results.json). The counts are the same on every machine, so CI requires an exact match, and the [benchmarks page](https://moritzbrantner.github.io/cloth-lab/benchmarks/) can repeat them in a browser. After an intended change, run `scripts/performance.py update` and explain the difference in the pull request.

For wall-clock times, run `cargo run --locked --release --example performance_profile`. It keeps whole-step, repeated-constraint, rigid-collision, and self-collision workloads paired so incremental costs remain visible without exposing benchmark-only solver authority. See [docs/performance.md](docs/performance.md) for the workload and comparability rules.

## Authority boundary

- `cloth-lab` owns cloth particles, XPBD constraints, cloth material parameters, self-collision experiments, and garment-specific behavior.
- `physics-engine` remains authoritative for reusable rigid-body and collision concepts. Cloth-specific experiments must not force cloth assumptions into the rigid-body core.
- Rendering observes simulation state; it does not own simulation behavior.
- Deterministic fixed-step behavior and reproducible fixtures are required before optimization claims are accepted.

See [ROADMAP.md](ROADMAP.md) for the staged plan.
