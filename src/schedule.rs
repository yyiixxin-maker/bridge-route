use crate::model::{Miss, Plan, Route, Scenario, Visit, METERS_PER_MINUTE};
use crate::network::{Network, INF};

pub(crate) type Routes = Vec<Vec<usize>>;
/// Lexicographic: fewer missed deliveries, then less driving, then fewer vehicles.
pub(crate) type Score = (usize, u32, usize);

pub(crate) struct Problem<'a> {
    pub s: &'a Scenario,
    pub g: &'a Network,
}

#[derive(Clone, Copy, Default)]
pub(crate) struct Progress {
    pub last: usize,
    pub time: u32,
    pub drive: u32,
    pub load: u32,
}

impl Problem<'_> {
    /// Validate an additional stop, including the shortest possible return trip.
    /// All shortest-path weights are non-negative, so a failed return bound prunes
    /// every continuation of this prefix as well.
    pub fn extend(&self, p: Progress, next: usize) -> Option<Progress> {
        let dest = &self.s.stops[next - 1];
        let travel = self.g.time[p.last][next];
        if travel == INF || p.load + dest.load > self.s.capacity {
            return None;
        }
        let start = (p.time + travel).max(dest.open);
        let time = start + self.s.service;
        if start > dest.close || time + self.g.time[next][0] > self.s.end {
            return None;
        }
        Some(Progress {
            last: next,
            time,
            drive: p.drive + travel,
            load: p.load + dest.load,
        })
    }

    pub fn cost(&self, route: &[usize]) -> Option<u32> {
        let p = route
            .iter()
            .try_fold(Progress::default(), |p, &i| self.extend(p, i))?;
        Some(p.drive + self.g.time[p.last][0])
    }

    pub fn score(&self, routes: &Routes) -> Option<Score> {
        let mut score = (self.s.stops.len(), 0, 0);
        for route in routes {
            score.0 -= route.len();
            score.1 += self.cost(route)?;
            score.2 += usize::from(!route.is_empty());
        }
        Some(score)
    }

    pub fn missing(&self, routes: &Routes) -> Vec<usize> {
        let mut used = vec![false; self.s.stops.len() + 1];
        for &i in routes.iter().flatten() {
            used[i] = true;
        }
        (1..used.len()).filter(|&i| !used[i]).collect()
    }

    fn explain(&self, index: usize) -> Miss {
        let stop = &self.s.stops[index - 1];
        let travel = self.g.time[0][index];
        let reason = if travel == INF {
            "disconnected"
        } else if stop.load > self.s.capacity {
            "oversize"
        } else if travel > stop.close {
            "window"
        } else if travel.max(stop.open) + self.s.service + travel > self.s.end {
            "shift"
        } else {
            "unassigned"
        };
        Miss {
            id: stop.id,
            reason,
        }
    }

    pub fn describe(&self, routes: &Routes) -> Plan {
        let mut output = vec![];
        let mut meters = 0;
        let mut finish = 0;
        for tour in routes.iter().filter(|r| !r.is_empty()) {
            let mut p = Progress::default();
            let mut visits = vec![];
            for &i in tour {
                let prev = p;
                p = self.extend(p, i).expect("internal routes must be feasible");
                visits.push(Visit {
                    id: self.s.stops[i - 1].id,
                    arrival: prev.time + self.g.time[prev.last][i],
                    start: p.time - self.s.service,
                    leave: p.time,
                    path: self.g.path(prev.last, i),
                });
            }
            let back = self.g.time[p.last][0];
            let distance = (p.drive + back) * METERS_PER_MINUTE;
            meters += distance;
            finish = finish.max(p.time + back);
            output.push(Route {
                vehicle: output.len() + 1,
                visits,
                load: p.load,
                meters: distance,
                finish: p.time + back,
                return_path: self.g.path(p.last, 0),
            });
        }
        let unserved: Vec<_> = self
            .missing(routes)
            .into_iter()
            .map(|i| self.explain(i))
            .collect();
        Plan {
            routes: output,
            meters,
            finish,
            served: self.s.stops.len() - unserved.len(),
            unserved,
        }
    }
}
