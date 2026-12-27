use bridge_solver::{solve, solve_json, Bridge, Point, Scenario, Stop, MAX_INPUT_BYTES};

const MORNING: &str = include_str!("../scenarios/morning.json");
const RUSH: &str = include_str!("../scenarios/rush.json");
const TINY: &str = include_str!("../scenarios/tiny.json");
const COUNTEREXAMPLE: &str = include_str!("../scenarios/counterexample.json");

fn scenario(text: &str) -> Scenario {
    serde_json::from_str(text).unwrap()
}

fn one_stop() -> Scenario {
    Scenario {
        name: "test".into(),
        depot: Point { x: 9, y: 6 },
        fleet: 1,
        capacity: 5,
        end: 120,
        service: 3,
        closed: vec![],
        stops: vec![Stop {
            id: 12,
            name: "target".into(),
            at: Point { x: 10, y: 6 },
            load: 2,
            open: 0,
            close: 100,
        }],
    }
}

#[test]
fn exact_reaches_a_known_lower_bound() {
    let r = solve(&one_stop()).unwrap();
    let plan = r.exact.unwrap();
    assert_eq!((plan.served, plan.meters, plan.finish), (1, 1800, 9));
    assert_eq!(plan.routes[0].visits[0].path.len(), 2);
}

#[test]
fn closing_a_bridge_changes_the_shortest_path() {
    let mut s = one_stop();
    s.closed.push(Bridge::Central);
    let report = solve(&s).unwrap();
    let visit = &report.optimized.routes[0].visits[0];
    assert_eq!(visit.arrival, 11); // 4 blocks north, 3 across, 4 back south
    assert!(visit.path.contains(&Point { x: 10, y: 2 }));
    assert_eq!(report.optimized.meters, 6600);
}

#[test]
fn disconnected_is_not_a_large_fake_distance() {
    let mut s = one_stop();
    s.closed = vec![Bridge::North, Bridge::Central, Bridge::South];
    let report = solve(&s).unwrap();
    for plan in [report.baseline, report.optimized, report.exact.unwrap()] {
        assert_eq!(plan.unserved[0].reason, "disconnected");
        assert!(plan.routes.is_empty());
        assert_eq!(plan.finish, 0);
        assert_eq!(plan.meters, 0);
    }
}

#[test]
fn waiting_and_inclusive_window_boundary() {
    let mut s = one_stop();
    s.stops[0].open = 30;
    s.stops[0].close = 30;
    s.end = 36;
    let report = solve(&s).unwrap();
    let v = &report.optimized.routes[0].visits[0];
    assert_eq!((v.arrival, v.start, v.leave), (3, 30, 33));
    assert_eq!(report.optimized.finish, 36);
    s.end = 35;
    assert_eq!(solve(&s).unwrap().optimized.unserved[0].reason, "shift");
}

#[test]
fn oversize_and_impossible_window_are_different() {
    let mut s = one_stop();
    s.stops[0].load = 6;
    assert_eq!(solve(&s).unwrap().optimized.unserved[0].reason, "oversize");
    s.stops[0].load = 5;
    s.stops[0].close = 2;
    assert_eq!(solve(&s).unwrap().optimized.unserved[0].reason, "window");
}

#[test]
fn collocated_deliveries_need_service_twice() {
    let mut s = one_stop();
    s.stops[0].at = s.depot;
    let mut other = s.stops[0].clone();
    other.id = 27;
    s.stops.push(other);
    let r = solve(&s).unwrap();
    assert_eq!(
        (r.optimized.served, r.optimized.finish, r.optimized.meters),
        (2, 6, 0)
    );
    assert_eq!(r.optimized.routes[0].visits[1].path.len(), 1);
}

#[test]
fn unused_vehicles_are_not_counted() {
    let mut s = one_stop();
    s.fleet = 6;
    let r = solve(&s).unwrap();
    assert_eq!(r.exact.unwrap().routes.len(), 1);
    assert_eq!(r.optimized.routes.len(), 1);
}

#[test]
fn capacity_is_per_vehicle() {
    let mut s = one_stop();
    let mut other = s.stops[0].clone();
    other.id = 78;
    other.load = 4;
    s.stops.push(other);
    let r = solve(&s).unwrap();
    assert_eq!(r.exact.unwrap().served, 1);
    s.fleet = 2;
    let r = solve(&s).unwrap();
    assert_eq!(r.exact.unwrap().served, 2);
    assert_eq!(r.optimized.routes.len(), 2);
}

#[test]
fn service_count_takes_priority_over_distance() {
    let s = scenario(RUSH);
    let r = solve(&s).unwrap();
    assert_eq!((r.baseline.served, r.optimized.served), (16, 19));
    assert_eq!(r.optimized.unserved[0].reason, "unassigned");
    assert!(r.exact.is_none());
}

#[test]
fn morning_distance_is_reproducible() {
    let r = solve(&scenario(MORNING)).unwrap();
    assert_eq!((r.baseline.served, r.baseline.meters), (18, 34800));
    assert_eq!((r.optimized.served, r.optimized.meters), (18, 31800));
    assert!(r.exact.is_none());
    assert_eq!(
        solve_json(MORNING.as_bytes()),
        solve_json(MORNING.as_bytes())
    );
}

#[test]
fn small_fixture_matches_exact_cost() {
    let r = solve(&scenario(TINY)).unwrap();
    let optimal = r.exact.unwrap();
    assert_eq!((optimal.served, optimal.meters), (8, 24000));
    assert_eq!(r.optimized.meters, optimal.meters);
}

#[test]
fn keep_a_counterexample_to_global_optimality() {
    let r = solve(&scenario(COUNTEREXAMPLE)).unwrap();
    assert_eq!(r.baseline.served, 5);
    assert_eq!(r.optimized.served, 6);
    let optimal = r.exact.unwrap();
    assert_eq!((optimal.served, optimal.meters), (7, 22800));
    assert!(r.optimized.meters < optimal.meters);
}

#[test]
fn reject_duplicate_ids_and_duplicate_closures() {
    let mut s = one_stop();
    s.stops.push(s.stops[0].clone());
    assert!(solve(&s).is_err());
    s.stops.pop();
    s.closed = vec![Bridge::North, Bridge::North];
    assert!(solve(&s).is_err());
}

#[test]
fn reject_impossible_input_domains() {
    let s = one_stop();
    for index in 0..10 {
        let mut t = s.clone();
        match index {
            0 => t.depot.x = 20,
            1 => t.stops[0].at.y = 14,
            2 => t.stops[0].open = 101,
            3 => t.end = 721,
            4 => t.stops[0].load = 0,
            5 => t.fleet = 7,
            6 => t.capacity = 0,
            7 => t.service = 0,
            8 => t.stops.clear(),
            _ => t.stops[0].name = " ".into(),
        }
        assert!(solve(&t).is_err());
    }
}

#[test]
fn exact_limit_and_stop_limit() {
    let mut t = one_stop();
    for n in 2..=40 {
        let mut stop = t.stops[0].clone();
        stop.id = n + 100;
        t.stops.push(stop);
        if n == 8 {
            assert!(solve(&t).unwrap().exact.is_some());
        }
        if n == 9 {
            assert!(solve(&t).unwrap().exact.is_none());
        }
    }
    assert!(solve(&t).is_ok());
    t.stops.push(t.stops[0].clone());
    assert!(solve(&t).is_err());
}

#[test]
fn reject_invalid_json_and_oversized_inputs() {
    assert!(solve_json(b"{}").is_err());
    assert!(solve_json(b"[").is_err());
    assert!(solve_json(&vec![b' '; MAX_INPUT_BYTES + 1]).is_err());
    assert!(solve_json(TINY.replace("\"fleet\"", "\"fleets\"").as_bytes()).is_err());
}
