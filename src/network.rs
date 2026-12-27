use crate::model::{Bridge, Point, Road, Scenario, HEIGHT, WIDTH};
use std::cmp::Reverse;
use std::collections::BinaryHeap;

pub(crate) const INF: u32 = u32::MAX / 4;
const N: usize = WIDTH * HEIGHT;

pub struct Network {
    pub roads: Vec<Road>,
    /// Index 0 is the depot. Customer i is represented by i+1 throughout the solver.
    pub time: Vec<Vec<u32>>,
    nodes: Vec<usize>,
    parents: Vec<Vec<usize>>,
}

fn east_cost(x: usize, y: usize, closed: &[Bridge]) -> Option<u32> {
    if x + 1 >= WIDTH {
        return None;
    }
    if x == WIDTH / 2 - 1 {
        return [Bridge::North, Bridge::Central, Bridge::South]
            .iter()
            .any(|b| b.row() == y && !closed.contains(b))
            .then_some(3);
    }
    // A railway yard and a canal interrupt two sets of otherwise regular blocks.
    if (x == 4 && (7..=10).contains(&y)) || (x == 15 && (2..=4).contains(&y)) {
        return None;
    }
    Some(1)
}

fn south_allowed(x: usize, y: usize) -> bool {
    y + 1 < HEIGHT && !(y == 4 && (2..=5).contains(&x)) && !(y == 9 && (13..=17).contains(&x))
}

fn dijkstra(adj: &[Vec<(usize, u32)>], src: usize) -> (Vec<u32>, Vec<usize>) {
    let mut dist = vec![INF; N];
    let mut parent = vec![N; N];
    let mut queue = BinaryHeap::new();
    dist[src] = 0;
    parent[src] = src;
    queue.push(Reverse((0, src)));
    while let Some(Reverse((cost, u))) = queue.pop() {
        if cost != dist[u] {
            continue;
        }
        for &(v, minutes) in &adj[u] {
            let next = cost + minutes;
            if next < dist[v] {
                parent[v] = u;
                dist[v] = next;
                queue.push(Reverse((next, v)));
            }
        }
    }
    (dist, parent)
}

impl Network {
    pub fn build(s: &Scenario) -> Self {
        let mut roads = vec![];
        let mut adj = vec![vec![]; N];
        let mut add = |a: usize, b: usize, minutes| {
            adj[a].push((b, minutes));
            adj[b].push((a, minutes));
            roads.push(Road {
                a: Point::from_node(a),
                b: Point::from_node(b),
                minutes,
            });
        };
        for u in 0..N {
            let Point { x, y } = Point::from_node(u);
            if let Some(t) = east_cost(x, y, &s.closed) {
                add(u, u + 1, t);
            }
            if south_allowed(x, y) {
                add(u, u + WIDTH, 1);
            }
        }
        let nodes: Vec<_> = std::iter::once(s.depot.node())
            .chain(s.stops.iter().map(|p| p.at.node()))
            .collect();
        let mut time = Vec::with_capacity(nodes.len());
        let mut parents = vec![];
        for &src in &nodes {
            let (dist, parent) = dijkstra(&adj, src);
            time.push(nodes.iter().map(|&v| dist[v]).collect());
            parents.push(parent);
        }
        Self {
            roads,
            time,
            nodes,
            parents,
        }
    }

    pub fn path(&self, a: usize, b: usize) -> Vec<Point> {
        let mut v = self.nodes[b];
        if self.parents[a][v] == N {
            return vec![];
        }
        let mut path = vec![Point::from_node(v)];
        while v != self.nodes[a] {
            v = self.parents[a][v];
            path.push(Point::from_node(v));
        }
        path.reverse();
        path
    }
}
