//! Deterministic multi-start insertion followed by local search.
use crate::schedule::{Problem, Progress, Routes};
use std::cmp::Reverse;

pub(crate) fn nearest(p: &Problem<'_>) -> Routes {
    let mut available: Vec<_> = (1..=p.s.stops.len()).collect();
    let mut routes = vec![vec![]; p.s.fleet];
    for tour in &mut routes {
        let mut state = Progress::default();
        loop {
            let choice = available
                .iter()
                .enumerate()
                .filter_map(|(pos, &i)| {
                    let next = p.extend(state, i)?;
                    let stop = &p.s.stops[i - 1];
                    Some(((p.g.time[state.last][i], stop.close, stop.id), pos, next))
                })
                .min_by_key(|&(rank, ..)| rank);
            let Some((_, pos, next)) = choice else { break };
            tour.push(available.remove(pos));
            state = next;
        }
    }
    routes
}

#[derive(Clone, Copy)]
enum Policy {
    Regret,
    Deadline,
    Cheapest,
}

/// The remaining stops compete for every position of every feasible route. Regret-2
/// prioritizes stops whose second-best insertion is much more expensive.
fn insert_missing(p: &Problem<'_>, routes: &mut Routes, policy: Policy) {
    let mut pending = p.missing(routes);
    while !pending.is_empty() {
        let mut winner = None;
        let costs: Vec<_> = routes.iter().map(|tour| p.cost(tour).unwrap()).collect();
        for (pi, &i) in pending.iter().enumerate() {
            let mut options = vec![];
            for (r, tour) in routes.iter_mut().enumerate() {
                for pos in 0..=tour.len() {
                    tour.insert(pos, i);
                    if let Some(cost) = p.cost(tour) {
                        options.push((cost - costs[r], tour.len() == 1, r, pos));
                    }
                    tour.remove(pos);
                }
            }
            if options.is_empty() {
                continue;
            }
            options.sort_unstable();
            let (extra, starts, r, pos) = options[0];
            let regret = options.get(1).map_or(1_000_000, |second| second.0 - extra);
            let stop = &p.s.stops[i - 1];
            let key = match policy {
                Policy::Regret => (Reverse(regret), extra, stop.close),
                Policy::Deadline => (Reverse(0), stop.close, extra),
                Policy::Cheapest => (Reverse(0), extra, stop.close),
            };
            let pick = (key, starts, stop.id, pi, r, pos);
            if winner.is_none_or(|prev| pick < prev) {
                winner = Some(pick);
            }
        }
        let Some((_, _, _, pi, r, pos)) = winner else {
            break;
        };
        routes[r].insert(pos, pending.remove(pi));
    }
}

/// A tight window can block insertion until a scheduled customer moves elsewhere.
/// Replace one visit, then try to put the displaced customer back on any vehicle.
fn repair(p: &Problem<'_>, routes: &mut Routes, mut consider: impl FnMut(&Routes)) {
    for pending in p.missing(routes) {
        if p.extend(Progress::default(), pending).is_none() {
            continue;
        }
        for r in 0..routes.len() {
            for original in 0..routes[r].len() {
                let displaced = routes[r].remove(original);
                for pos in 0..=routes[r].len() {
                    routes[r].insert(pos, pending);
                    if p.cost(&routes[r]).is_some() {
                        consider(routes);
                        for target in 0..routes.len() {
                            for index in 0..=routes[target].len() {
                                routes[target].insert(index, displaced);
                                consider(routes);
                                routes[target].remove(index);
                            }
                        }
                    }
                    routes[r].remove(pos);
                }
                routes[r].insert(original, displaced);
            }
        }
    }
}

/// Exhaust one neighborhood per iteration. Recheck the full service schedule for
/// each move: shortening one leg can still invalidate a downstream time window.
fn improve(p: &Problem<'_>, mut routes: Routes) -> Routes {
    for _ in 0..40 {
        insert_missing(p, &mut routes, Policy::Regret);
        let mut best = p.score(&routes).unwrap();
        let mut chosen = None;
        let mut consider = |candidate: &Routes| {
            if let Some(score) = p.score(candidate) {
                if score < best {
                    best = score;
                    chosen = Some(candidate.clone());
                }
            }
        };
        for a in 0..routes.len() {
            for i in 0..routes[a].len() {
                // 2-opt reversal in one route.
                for j in i + 1..routes[a].len() {
                    routes[a][i..=j].reverse();
                    consider(&routes);
                    routes[a][i..=j].reverse();
                }
                // Exchange two customers, including between vehicles.
                for b in a..routes.len() {
                    let first = if a == b { i + 1 } else { 0 };
                    for j in first..routes[b].len() {
                        let (x, y) = (routes[a][i], routes[b][j]);
                        routes[a][i] = y;
                        routes[b][j] = x;
                        consider(&routes);
                        routes[a][i] = x;
                        routes[b][j] = y;
                    }
                }
                // Move a single stop, possibly changing the number of active routes.
                let value = routes[a].remove(i);
                for b in 0..routes.len() {
                    for j in 0..=routes[b].len() {
                        if a == b && i == j {
                            continue;
                        }
                        routes[b].insert(j, value);
                        consider(&routes);
                        routes[b].remove(j);
                    }
                }
                routes[a].insert(i, value);
            }
        }
        repair(p, &mut routes, consider);
        match chosen {
            Some(next) => routes = next,
            None => break,
        }
    }
    routes
}

pub(crate) fn optimize(p: &Problem<'_>, baseline: &Routes) -> Routes {
    let mut best = improve(p, baseline.clone());
    for policy in [Policy::Regret, Policy::Deadline, Policy::Cheapest] {
        let mut routes = vec![vec![]; p.s.fleet];
        insert_missing(p, &mut routes, policy);
        let candidate = improve(p, routes);
        if p.score(&candidate).unwrap() < p.score(&best).unwrap() {
            best = candidate;
        }
    }
    best
}
