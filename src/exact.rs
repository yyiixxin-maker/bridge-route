//! Exact reference for at most eight deliveries. Used to measure heuristic gaps.
//! Phase 1 enumerates every feasible ordering, retaining a shortest tour per subset.
//! Phase 2 partitions disjoint subsets across at most 'fleet' identical vehicles.

use crate::schedule::{Problem, Progress, Routes};

pub(crate) const EXACT_LIMIT: usize = 8;

#[derive(Clone)]
struct Tour {
    cost: u32,
    order: Vec<usize>,
}

fn enumerate(
    p: &Problem<'_>,
    mask: usize,
    state: Progress,
    prefix: &mut Vec<usize>,
    tours: &mut [Option<Tour>],
) {
    let cost = state.drive + p.g.time[state.last][0];
    if tours[mask].as_ref().is_none_or(|t| t.cost > cost) {
        tours[mask] = Some(Tour {
            cost,
            order: prefix.clone(),
        });
    }
    // Never prune solely by distance: a longer prefix can finish earlier due to waiting.
    for i in 1..=p.s.stops.len() {
        let bit = 1 << (i - 1);
        if mask & bit != 0 {
            continue;
        }
        if let Some(next) = p.extend(state, i) {
            prefix.push(i);
            enumerate(p, mask | bit, next, prefix, tours);
            prefix.pop();
        }
    }
}

#[derive(Clone, Default)]
struct Split {
    cost: u32,
    masks: Vec<usize>,
}

pub(crate) fn exact(p: &Problem<'_>) -> Option<Routes> {
    let n = p.s.stops.len();
    if n > EXACT_LIMIT {
        return None;
    }
    let size = 1 << n;
    let mut tours = vec![None; size];
    enumerate(p, 0, Progress::default(), &mut vec![], &mut tours);
    let mut dp = vec![None; size];
    dp[0] = Some(Split::default());
    for _ in 0..p.s.fleet {
        let previous = dp.clone();
        for (mask, slot) in dp.iter_mut().enumerate().skip(1) {
            let mut sub = mask;
            while sub > 0 {
                if let (Some(tour), Some(rest)) = (&tours[sub], &previous[mask ^ sub]) {
                    let cost = rest.cost + tour.cost;
                    let key = (cost, rest.masks.len() + 1);
                    if slot
                        .as_ref()
                        .is_none_or(|old| key < (old.cost, old.masks.len()))
                    {
                        let mut masks = rest.masks.clone();
                        masks.push(sub);
                        *slot = Some(Split { cost, masks });
                    }
                }
                sub = (sub - 1) & mask;
            }
        }
    }
    let (_, best) = dp
        .iter()
        .enumerate()
        .filter_map(|(i, state)| state.as_ref().map(|s| (i, s)))
        .min_by_key(|(mask, s)| (n - mask.count_ones() as usize, s.cost, s.masks.len()))
        .unwrap();
    Some(
        best.masks
            .iter()
            .map(|&mask| tours[mask].as_ref().unwrap().order.clone())
            .collect(),
    )
}
