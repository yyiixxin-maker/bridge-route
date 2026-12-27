use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

pub const WIDTH: usize = 20;
pub const HEIGHT: usize = 14;
pub const MAX_STOPS: usize = 40;
pub const METERS_PER_MINUTE: u32 = 300;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Point {
    pub x: usize,
    pub y: usize,
}

impl Point {
    pub(crate) fn node(self) -> usize {
        self.y * WIDTH + self.x
    }

    pub(crate) fn from_node(i: usize) -> Self {
        Self {
            x: i % WIDTH,
            y: i / WIDTH,
        }
    }

    fn within_grid(self) -> bool {
        self.x < WIDTH && self.y < HEIGHT
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Bridge {
    North,
    Central,
    South,
}

impl Bridge {
    pub(crate) fn row(self) -> usize {
        match self {
            Self::North => 2,
            Self::Central => 6,
            Self::South => 11,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Stop {
    pub id: u16,
    pub name: String,
    pub at: Point,
    pub load: u32,
    pub open: u32,
    pub close: u32,
}

/// All times are integer minutes after 08:00. The time window constrains service start.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scenario {
    pub name: String,
    pub depot: Point,
    pub fleet: usize,
    pub capacity: u32,
    pub service: u32,
    pub end: u32,
    pub closed: Vec<Bridge>,
    pub stops: Vec<Stop>,
}

impl Scenario {
    pub fn validate(&self) -> Result<(), String> {
        if self.name.trim().is_empty() || self.name.chars().count() > 48 {
            return Err("场景名称应为 1 至 48 个字符".into());
        }
        if !self.depot.within_grid() {
            return Err("仓库坐标超出路网".into());
        }
        if !(1..=6).contains(&self.fleet) || !(1..=100).contains(&self.capacity) {
            return Err("车辆数应为 1 至 6，单车容量应为 1 至 100 件".into());
        }
        if !(1..=720).contains(&self.end) || !(1..=30).contains(&self.service) {
            return Err("班次时长应为 1 至 720 分钟，服务时间应为 1 至 30 分钟".into());
        }
        if self.closed.iter().collect::<BTreeSet<_>>().len() != self.closed.len() {
            return Err("封桥列表含有重复项".into());
        }
        if self.stops.is_empty() || self.stops.len() > MAX_STOPS {
            return Err(format!("每个场景需要 1 至 {MAX_STOPS} 个站点"));
        }
        let mut ids = BTreeSet::new();
        for s in &self.stops {
            if !(1..=9999).contains(&s.id) || !ids.insert(s.id) {
                return Err(format!("站点编号 {} 重复或超出 1 至 9999", s.id));
            }
            if s.name.trim().is_empty() || s.name.chars().count() > 48 || !s.at.within_grid() {
                return Err(format!("站点 {} 名称或坐标无效", s.id));
            }
            if s.open > s.close || s.close > 720 || !(1..=100).contains(&s.load) {
                return Err(format!("站点 {} 的时间窗或件数无效", s.id));
            }
        }
        Ok(())
    }
}

#[derive(Debug, Serialize)]
pub struct Visit {
    pub id: u16,
    pub arrival: u32,
    pub start: u32,
    pub leave: u32,
    pub path: Vec<Point>,
}

#[derive(Debug, Serialize)]
pub struct Route {
    pub vehicle: usize,
    pub visits: Vec<Visit>,
    pub load: u32,
    pub meters: u32,
    pub finish: u32,
    pub return_path: Vec<Point>,
}

#[derive(Debug, Serialize)]
pub struct Miss {
    pub id: u16,
    pub reason: &'static str,
}

#[derive(Debug, Serialize)]
pub struct Plan {
    pub routes: Vec<Route>,
    pub unserved: Vec<Miss>,
    pub meters: u32,
    pub finish: u32,
    pub served: usize,
}

#[derive(Debug, Serialize)]
pub struct Road {
    pub a: Point,
    pub b: Point,
    pub minutes: u32,
}

#[derive(Debug, Serialize)]
pub struct Report {
    pub baseline: Plan,
    pub optimized: Plan,
    pub exact: Option<Plan>,
    pub roads: Vec<Road>,
}
