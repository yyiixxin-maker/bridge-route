import type { Point, Plan, Road, Route, Scenario, Stop } from "./engine";

export const palette = ["#1266ce", "#008373", "#d46016", "#9b49b7", "#be3a66", "#4f6092"];
export const color = (r: Route) => palette[r.vehicle - 1];

const svg = document.querySelector<SVGSVGElement>("#map")!;
const land = document.querySelector<SVGGElement>("#land")!;
const paths = document.querySelector<SVGGElement>("#paths")!;
const stops = document.querySelector<SVGGElement>("#stops")!;
const vans = document.querySelector<SVGGElement>("#vans")!;
const hint = document.querySelector<HTMLElement>("#hover")!;
const area = document.querySelector<HTMLElement>(".map-area")!;
const WIDTH = 1100,
  HEIGHT = 752;
const coord = (p: Point) => p.x + "," + p.y;
const bank = (row: number) => 19 * Math.sin((row + 1) * 0.44) - (row - 6.5) * 2.6;
const xy = (x: number, y: number): Point => ({
  x: Math.round(77 + 45 * x + (x >= 10 ? 91 : 0) + bank(y) + 5 * Math.sin(x * 0.8 + y * 0.15)),
  y: Math.round(
    82 + 45 * y + Math.sin(x * 0.36 + y * 0.22) * 10 + (x - 10) * 0.9 + 4 * Math.sin(y * 1.2),
  ),
});
const project = (p: Point) => xy(p.x, p.y);
const blend = (a: Point, b: Point, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const point = ({ x, y }: Point) => Math.round(x * 10) / 10 + "," + Math.round(y * 10) / 10;
const polyline = (pts: Point[]) => "M" + pts.map(point).join("L");
const offset = ({ x, y }: Point, dx: number, dy: number) => ({ x: x + dx, y: y + dy });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const line = (d: string, stroke: string, w: number, extra = "") =>
  '<path d="' +
  d +
  '" fill="none" stroke="' +
  stroke +
  '" stroke-width="' +
  w +
  '" stroke-linejoin="round" stroke-linecap="round" ' +
  extra +
  "/>";
const fill = (d: string, c: string) => '<path d="' + d + '" fill="' + c + '"/>';
const text = (p: Point, word: string, size: number, c: string, extra = "") =>
  '<text x="' +
  p.x +
  '" y="' +
  p.y +
  '" text-anchor="middle" font-size="' +
  size +
  '" fill="' +
  c +
  '" ' +
  extra +
  ">" +
  word +
  "</text>";
const edgeMinutes = (a: Point, b: Point) => (a.x < 10 !== b.x < 10 ? 3 : 1);
const pins = Array.from({ length: 280 }, (_, i) => ({ x: i % 20, y: Math.floor(i / 20) }));

/** Art direction lives here. Distances and feasible edges always come from the solver. */
function background(roads: Road[], s: Scenario) {
  let blocks = "",
    light = "",
    roofs = "",
    parks = "",
    trees = "",
    streets = "",
    major = "",
    bridges = "";
  const park = (x: number, y: number) =>
    (x >= 2 && x <= 4 && y === 4) ||
    (x === 4 && y >= 7 && y <= 9) ||
    (x >= 13 && x <= 16 && y === 9) ||
    (x === 15 && y >= 2 && y <= 3) ||
    (x >= 7 && x <= 8 && y === 0) ||
    (x === 11 && y === 8) ||
    (x === 17 && y === 12) ||
    (x === 1 && y === 10) ||
    (x === 14 && y === 0) ||
    (x === 6 && y === 11) ||
    (x === 12 && y === 3);
  // Extend the street texture beyond the dispatch grid for wide displays.
  for (let y = -8; y < 22; y++)
    for (let x = -9; x < 28; x++) {
      if (x === 9) continue;
      const corners = [xy(x, y), xy(x + 1, y), xy(x + 1, y + 1), xy(x, y + 1)];
      const center = blend(corners[0], corners[2], 0.5);
      const inset = (r: number) => corners.map((p) => blend(p, center, r));
      const polygon = polyline(inset(0.11)) + "Z";
      const seed = Math.abs((x * 859 + y * 653 + x * y * 79) % 17);
      if (park(x, y)) {
        parks += polygon;
        for (const p of inset(0.48)) trees += "M" + point(p) + "m-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0";
      } else {
        if (seed % 3) blocks += polygon;
        else light += polygon;
        // Two slight variations in roof orientation break the repeating block grid.
        if (x >= -2 && x < 22 && y >= -3 && y < 17 && seed % 5 !== 0) {
          const [a, b, c, d] = inset(0.33);
          if (seed % 2) {
            roofs += polyline([a, b, blend(b, c, 0.31), blend(a, d, 0.31)]) + "Z";
            roofs += polyline([d, c, blend(c, b, 0.44), blend(d, a, 0.44)]) + "Z";
          } else {
            roofs += polyline([a, d, blend(d, c, 0.37), blend(a, b, 0.37)]) + "Z";
            roofs += polyline([b, c, blend(c, d, 0.43), blend(b, a, 0.43)]) + "Z";
          }
        }
      }
    }
  const river = polyline(
    Array.from({ length: 35 }, (_, i) => ({ x: 550 + bank(i - 10), y: 82 + (i - 10) * 45 })),
  );
  for (const { a, b, minutes } of roads) {
    const d = polyline([project(a), project(b)]);
    if (minutes === 3) bridges += d;
    else if ((a.x === b.x && [1, 6, 12, 18].includes(a.x)) || (a.y === b.y && [2, 6, 11].includes(a.y)))
      major += d;
    else streets += d;
  }
  let art = '<rect x="-550" y="-520" width="2200" height="1800" fill="#f9faf7"/>';
  art += fill(blocks, "#e8ebe5") + fill(light, "#edf0ed") + fill(roofs, "#dfe4df");
  art += fill(parks, "#cee5cb") + fill(trees, "#aed5b4");
  art += line(river, "#c6e1c9", 109) + line(river, "#ecf5f3", 93) + line(river, "#acd9ef", 85);
  art += line(streets, "#fefffc", 5) + line(major, "#dadfdc", 11) + line(major, "#fffef7", 9);
  if (bridges) art += line(bridges, "#91afba", 15) + line(bridges, "#fffdf6", 11);
  for (const [row, id, name] of [
    [2, "north", "北桥"],
    [6, "central", "中桥"],
    [11, "south", "南桥"],
  ] as const) {
    const center = blend(xy(9, row), xy(10, row), 0.5);
    const closed = s.closed.includes(id);
    if (closed) {
      art += line(polyline([xy(9, row), xy(10, row)]), "#c34d45", 4, 'stroke-dasharray="6 8"');
      art +=
        '<g transform="translate(' +
        point(center) +
        ')"><circle r="11" fill="#be3948" stroke="white" stroke-width="2"/><path d="M-5 0H5" stroke="white" stroke-width="3"/></g>';
    }
    art += text(
      offset(center, 0, -15),
      name + (closed ? "封闭" : ""),
      13,
      closed ? "#a02334" : "#316883",
      'font-weight="600" stroke="#d7edf5" paint-order="stroke" stroke-width="3"',
    );
  }
  for (const [y, t] of [
    [3.6, "澜"],
    [4.5, "江"],
  ] as const)
    art += text({ x: 550 + bank(y), y: 82 + y * 45 }, t, 16, "#518cae", 'font-weight="600"');
  return art;
}

function districtLabels(s: Scenario, plan: Plan) {
  const occupied = s.stops.map((stop) => project(stop.at)).concat([project(s.depot)]);
  const roads: Point[] = [];
  for (const r of plan.routes) {
    for (const path of [...r.visits.map((v) => v.path), r.return_path]) {
      for (let i = 1; i < path.length; i++) {
        const a = project(path[i - 1]),
          b = project(path[i]);
        for (let t = 0; t <= 1; t += 0.2) roads.push(blend(a, b, t));
      }
    }
  }
  let labels = "";
  for (const [x, y, name] of [
    [2.9, 1.12, "松林区"],
    [6.7, 4.2, "老城区"],
    [2.6, 9.55, "西岸公园"],
    [13.3, 0.48, "云桥区"],
    [16.5, 6.4, "临江新区"],
    [13.8, 10.48, "新港区"],
  ] as const) {
    const width = name.length * 9,
      p = xy(x, y);
    for (const [dx, dy] of [
      [0, 0],
      [0, -25],
      [0, 25],
      [-45, 0],
      [45, 0],
      [-40, 25],
      [0, 48],
      [50, -25],
    ]) {
      const at = offset(p, dx, dy);
      const touches = (pt: Point, pad: number) =>
        Math.abs(pt.x - at.x) < width + pad && Math.abs(pt.y - at.y + 5) < 10 + pad;
      if (at.y < 85 || occupied.some((pt) => touches(pt, 23)) || roads.some((pt) => touches(pt, 6)))
        continue;
      labels += text(
        at,
        name,
        15,
        "#738675",
        'font-weight="600" letter-spacing="3" stroke="#f8fbf6" stroke-width="3" paint-order="stroke"',
      );
      break;
    }
  }
  return labels;
}

// Shared corridors need a stripe per vehicle, otherwise the last line hides its peers.
function sharedStreets(routes: Route[]) {
  const edges = new Map<string, { from: Point; to: Point; colors: Set<string> }>();
  for (const r of routes) {
    for (const leg of [...r.visits.map((v) => v.path), r.return_path]) {
      for (let i = 1; i < leg.length; i++) {
        const a = leg[i - 1],
          b = leg[i];
        const [from, to] = a.x < b.x || a.y < b.y ? [a, b] : [b, a];
        const key = coord(from) + "-" + coord(to);
        if (!edges.has(key)) edges.set(key, { from: project(from), to: project(to), colors: new Set() });
        edges.get(key)!.colors.add(color(r));
      }
    }
  }
  let below = "",
    above = "";
  for (const { from, to, colors } of edges.values()) {
    if (colors.size < 2) continue;
    const width = Math.max(2.4, 9 / colors.size),
      length = distance(from, to);
    below += line(polyline([from, to]), "white", width * colors.size + 4);
    [...colors].forEach((c, i) => {
      const delta = (i - (colors.size - 1) / 2) * width;
      const dx = ((to.y - from.y) / length) * delta,
        dy = ((from.x - to.x) / length) * delta;
      above += line(polyline([offset(from, dx, dy), offset(to, dx, dy)]), c, width - 0.5);
    });
  }
  return below + above;
}

function drawRoute(route: Route) {
  const c = color(route);
  const points = route.visits
    .flatMap((visit) => visit.path)
    .concat(route.return_path)
    .map(project);
  const path = polyline(points);
  let arrows = "";
  // Orient one small chevron per long leg, away from the endpoints.
  for (const { path: leg } of route.visits) {
    if (leg.length < 3) continue;
    const i = Math.floor((leg.length - 1) / 2);
    const a = project(leg[i]),
      b = project(leg[i + 1]);
    const center = blend(a, b, 0.5);
    const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    arrows +=
      '<path d="M-4 -4L2.5 0L-4 4" transform="translate(' +
      point(center) +
      ") rotate(" +
      angle +
      ')" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  return line(path, "#ffffff", 10) + line(path, c, 6.3) + arrows;
}

function vehiclePosition(route: Route, time: number) {
  let depart = 0;
  let path = route.return_path;
  for (const v of route.visits) {
    if (time < v.arrival) {
      path = v.path;
      break;
    }
    if (time <= v.leave) return project(v.path[v.path.length - 1]);
    depart = v.leave;
  }
  let elapsed = time - depart;
  for (let i = 1; i < path.length; i++) {
    const span = edgeMinutes(path[i - 1], path[i]);
    if (elapsed <= span) return blend(project(path[i - 1]), project(path[i]), elapsed / span);
    elapsed -= span;
  }
  return project(path[path.length - 1]);
}

function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export class City {
  private zoom = 1;
  private center = { x: WIDTH / 2, y: HEIGHT / 2 };
  private baseWidth = WIDTH;
  private baseHeight = HEIGHT;
  private drag?: { start: Point; origin: Point; moved: boolean; id: number };
  private active: Route[] = [];
  private lastClosed = "";
  private scale = 1;
  private saved?: [Scenario, Plan, number | null];
  private notes = new Map<number, string>();
  private selecting = false;

  constructor(
    private edit: (stopId: number) => void,
    private place: (point: Point) => void,
  ) {
    new ResizeObserver(() => this.layout()).observe(svg);
    document.querySelector("#zoom-in")!.addEventListener("click", () => this.setZoom(this.zoom * 1.32));
    document.querySelector("#zoom-out")!.addEventListener("click", () => this.setZoom(this.zoom / 1.32));
    document.querySelector("#fit")!.addEventListener("click", () => this.reset());
    svg.addEventListener(
      "wheel",
      (e) => {
        if (Math.abs(e.deltaY) < 1) return;
        e.preventDefault();
        this.setZoom(this.zoom * (e.deltaY < 0 ? 1.14 : 1 / 1.14), { x: e.clientX, y: e.clientY });
      },
      { passive: false },
    );
    svg.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      if ((e.target as Element).closest(".marker") && !this.selecting) return;
      this.drag = {
        start: { x: e.clientX, y: e.clientY },
        origin: this.center,
        moved: false,
        id: e.pointerId,
      };
      svg.setPointerCapture(e.pointerId);
    });
    svg.addEventListener("pointermove", (e) => {
      if (!this.drag || this.drag.id !== e.pointerId) return;
      const dx = e.clientX - this.drag.start.x,
        dy = e.clientY - this.drag.start.y;
      if (Math.hypot(dx, dy) < 4 && !this.drag.moved) return;
      this.drag.moved = true;
      if (this.zoom === 1) return;
      svg.classList.add("panning");
      const ratio = this.baseWidth / (svg.clientWidth * this.zoom);
      this.center = offset(this.drag.origin, -dx * ratio, -dy * ratio);
      this.view();
    });
    svg.addEventListener("pointerup", (e) => {
      if (!this.drag || this.drag.id !== e.pointerId) return;
      if (!this.drag.moved && this.selecting) {
        const at = this.toWorld(e.clientX, e.clientY);
        const nearest = pins.reduce((best, p) =>
          distance(at, project(p)) < distance(at, project(best)) ? p : best,
        );
        this.place({ ...nearest });
      }
      this.drag = undefined;
      svg.classList.remove("panning");
    });
    svg.addEventListener("pointercancel", () => {
      this.drag = undefined;
      svg.classList.remove("panning");
    });
    stops.addEventListener("click", (e) => {
      const item = (e.target as Element).closest<SVGGElement>(".marker");
      if (item && !this.selecting) this.edit(Number(item.dataset.id));
    });
    stops.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const item = (e.target as Element).closest<SVGGElement>(".marker");
      if (item && !this.selecting) {
        e.preventDefault();
        this.edit(Number(item.dataset.id));
      }
    });
    stops.addEventListener("pointermove", (e) => {
      const item = (e.target as Element).closest<SVGGElement>(".marker");
      if (!item || this.selecting || e.pointerType === "touch") {
        hint.hidden = true;
        return;
      }
      const rect = area.getBoundingClientRect();
      hint.textContent = this.notes.get(Number(item.dataset.id)) || "";
      hint.hidden = false;
      hint.style.left =
        Math.max(4, Math.min(rect.width - hint.offsetWidth - 10, e.clientX - rect.left + 16)) + "px";
      hint.style.top = Math.max(6, e.clientY - rect.top - hint.offsetHeight - 12) + "px";
    });
    stops.addEventListener("pointerleave", () => {
      hint.hidden = true;
    });
  }

  setSelecting(active: boolean) {
    this.selecting = active;
    svg.classList.toggle("adding", active);
    hint.hidden = true;
  }

  private toWorld(x: number, y: number) {
    const matrix = svg.getScreenCTM()!.inverse();
    return new DOMPoint(x, y).matrixTransform(matrix);
  }

  reset() {
    this.center = { x: WIDTH / 2, y: HEIGHT / 2 };
    this.setZoom(1);
  }

  private setZoom(zoom: number, focus?: Point) {
    const before = focus ? this.toWorld(focus.x, focus.y) : this.center;
    const next = Math.max(1, Math.min(3.5, zoom));
    this.center = blend(before, this.center, this.zoom / next);
    this.zoom = next;
    this.layout();
  }

  private layout() {
    const w = svg.clientWidth,
      h = svg.clientHeight;
    if (!w || !h) return;
    const ratio = Math.max(WIDTH / w, HEIGHT / h);
    this.baseWidth = w * ratio;
    this.baseHeight = h * ratio;
    this.scale = Math.max(0.72, Math.min(2.1, (ratio / this.zoom) ** 0.73));
    this.view();
    if (this.saved) this.drawStops(...this.saved);
  }

  private view() {
    const w = this.baseWidth / this.zoom,
      h = this.baseHeight / this.zoom;
    const limit = (v: number, a: number, b: number) =>
      a > b ? (a + b) / 2 : Math.max(a, Math.min(b, v));
    this.center = {
      x: limit(this.center.x, w / 2, WIDTH - w / 2),
      y: limit(this.center.y, h / 2, HEIGHT - h / 2),
    };
    svg.setAttribute("viewBox", [this.center.x - w / 2, this.center.y - h / 2, w, h].join(" "));
    svg.classList.toggle("zoomed", this.zoom > 1);
  }

  render(s: Scenario, report: Plan, roads: Road[], selected: number | null, notes: Map<number, string>) {
    this.saved = [s, report, selected];
    this.notes = notes;
    hint.hidden = true;
    const key = JSON.stringify(s.closed);
    if (this.lastClosed !== key) {
      land.innerHTML = background(roads, s);
      this.lastClosed = key;
    }
    document.querySelector("#districts")!.innerHTML = districtLabels(s, report);
    this.active = report.routes.filter((r) => selected === null || r.vehicle === selected);
    paths.innerHTML =
      report.routes
        .filter((r) => !this.active.includes(r))
        .map((r) => '<g opacity=".16">' + drawRoute(r) + "</g>")
        .join("") +
      this.active.map(drawRoute).join("") +
      sharedStreets(this.active);
    this.layout();
    this.animate(0);
  }

  private drawStops(s: Scenario, plan: Plan, selected: number | null) {
    const routes = new Map<number, Route>();
    for (const r of plan.routes) for (const v of r.visits) routes.set(v.id, r);
    const members = new Map<string, Stop[]>();
    for (const stop of s.stops) {
      const key = coord(stop.at);
      if (!members.has(key)) members.set(key, []);
      members.get(key)!.push(stop);
    }
    let art = "";
    const home = project(s.depot);
    for (const stop of s.stops) {
      const route = routes.get(stop.id);
      const visible = selected === null || !route || route.vehicle === selected;
      const c = route ? color(route) : "#ad3248";
      let p = project(stop.at);
      const siblings = members.get(coord(stop.at))!;
      if (siblings.length > 1 || coord(stop.at) === coord(s.depot)) {
        const a = (siblings.indexOf(stop) / siblings.length) * Math.PI * 2 - 0.78;
        const shift = 28 * this.scale;
        const next = offset(p, Math.cos(a) * shift, Math.sin(a) * shift);
        art += line(polyline([p, next]), c, 1.5);
        p = next;
      }
      const size = stop.id >= 1000 ? 9 : stop.id >= 100 ? 11 : 14;
      art +=
        '<g class="marker" data-id="' +
        stop.id +
        '" role="button" tabindex="0" aria-label="' +
        escape(stop.id + " " + stop.name) +
        '" transform="translate(' +
        point(p) +
        ") scale(" +
        this.scale +
        ')" opacity="' +
        (visible ? 1 : 0.4) +
        '">';
      art += '<circle r="22" class="halo" fill="' + c + '"/><circle cy="1.7" r="15" fill="#15375325"/>';
      art +=
        '<circle class="shape" r="14.3" fill="' +
        (route ? c : "white") +
        '" stroke="' +
        (route ? "white" : c) +
        '" stroke-width="2.7"/>';
      art +=
        text({ x: 0, y: size * 0.35 }, String(stop.id), size, route ? "white" : c, 'font-weight="700"') +
        "</g>";
    }
    art +=
      '<g transform="translate(' +
      point(home) +
      ") scale(" +
      this.scale +
      ')" pointer-events="none"><rect x="-19" y="-19" width="38" height="38" rx="9" fill="#17314b" stroke="white" stroke-width="3"/><path d="M-10 9V-4L0-10 10-4V9H-10M-5 9V0H5V9M-5 4H5" fill="none" stroke="white" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"/></g>';
    stops.innerHTML = art;
  }

  animate(time: number) {
    let icons = "";
    for (const r of this.active) {
      if (time <= 0 || time >= r.finish) continue;
      const p = vehiclePosition(r, time);
      icons +=
        '<g transform="translate(' +
        point(p) +
        ") scale(" +
        this.scale +
        ')" fill="' +
        color(r) +
        '" stroke="white" stroke-width="2"><rect x="-13" y="-9" width="18" height="16" rx="3"/><path d="M5 -5h5l5 6v6H5Z"/><circle cx="-7" cy="8" r="4"/><circle cx="9" cy="8" r="4"/></g>';
    }
    vans.innerHTML = icons;
  }
}
