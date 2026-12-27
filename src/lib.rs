//! Vehicle routing on a small synthetic street graph, shared by CLI and browser.
mod exact;
mod heuristic;
mod model;
mod network;
mod schedule;
#[cfg(target_arch = "wasm32")]
mod wasm;

pub use model::*;
use network::Network;
use schedule::Problem;

pub const MAX_INPUT_BYTES: usize = 256 * 1024;

pub fn solve(s: &Scenario) -> Result<Report, String> {
    s.validate()?;
    let g = Network::build(s);
    let p = Problem { s, g: &g };
    let greedy = heuristic::nearest(&p);
    let improved = heuristic::optimize(&p, &greedy);
    let optimal = exact::exact(&p);
    Ok(Report {
        baseline: p.describe(&greedy),
        optimized: p.describe(&improved),
        exact: optimal.as_ref().map(|tour| p.describe(tour)),
        roads: g.roads,
    })
}

pub fn solve_json(bytes: &[u8]) -> Result<String, String> {
    if bytes.len() > MAX_INPUT_BYTES {
        return Err("场景文件不能超过 256 KiB".into());
    }
    let s: Scenario =
        serde_json::from_slice(bytes).map_err(|e| format!("JSON 场景格式错误，{e}"))?;
    serde_json::to_string(&solve(&s)?).map_err(|e| e.to_string())
}
