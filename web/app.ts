import {
  createSolver,
  type Bridge,
  type Method,
  type Miss,
  type Plan,
  type Point,
  type Route,
  type Scenario,
  type Stop,
} from "./engine";
import { City, color } from "./map";
import morning from "../scenarios/morning.json";
import rush from "../scenarios/rush.json";
import tiny from "../scenarios/tiny.json";
import counterexample from "../scenarios/counterexample.json";

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => el<HTMLButtonElement>(id);
const select = (id: string) => el<HTMLSelectElement>(id);
const input = (id: string) => el<HTMLInputElement>(id);
const dialog = (id: string) => el<HTMLDialogElement>(id);
const add = (parent: Element, tag: string, cls: string, text?: string) => {
  const item = document.createElement(tag);
  item.className = cls;
  if (text !== undefined) item.textContent = text;
  parent.append(item);
  return item;
};
const pad = (n: number) => String(n).padStart(2, "0");
const clock = (minute: number) => pad(8 + Math.floor(minute / 60)) + ":" + pad(Math.floor(minute % 60));
const parseClock = (text: string) => {
  const [h, m] = text.split(":").map(Number);
  return (h - 8) * 60 + m;
};
const km = (meters: number) => (meters / 1000).toFixed(1);
const icon = (name: string) => '<svg aria-hidden="true"><use href="#i-' + name + '"/></svg>';
const reason: Record<Miss["reason"], string> = {
  disconnected: "跨江道路不通",
  oversize: "超过单车容量",
  window: "赶不上时间窗",
  shift: "无法按时回仓",
  unassigned: "本方案未排入",
};
const methods: Record<Method, string> = { baseline: "就近派送", optimized: "优化方案", exact: "精确解" };
const examples = [morning, rush, tiny, counterexample] as Scenario[];
const solve = createSolver();
const city = new City(editStop, placeStop);
const selectedScene = select("scene");
const builtins = ["morning", "rush", "tiny", "counterexample"];
const requested = new URLSearchParams(location.search).get("scene") ?? "";
examples.forEach((s, i) => selectedScene.add(new Option(s.name, String(i))));
selectedScene.selectedIndex = Math.max(0, builtins.indexOf(requested));
let initial = examples[selectedScene.selectedIndex];
let scenario = structuredClone(initial);
let result = solve(scenario);
let method: Method = "optimized";
let active: number | null = null;
let editing: Stop | null = null;
let placing: "new" | Stop | null = null;
let playing = false,
  minute = 0,
  previous = 0,
  frame = 0,
  toastTimer = 0;
const getPlan = (): Plan => result[method]!;
const findStop = (id: number) => scenario.stops.find((s) => s.id === id)!;

function toast(message: string) {
  const notice = el("notice");
  notice.textContent = message;
  notice.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (notice.hidden = true), 4200);
}
function evaluate(candidate: Scenario) {
  try {
    const next = solve(candidate);
    result = next;
    scenario = candidate;
    active = null;
    if (method === "exact" && !result.exact) method = "optimized";
    placingMode(null);
    render();
    return true;
  } catch (err) {
    toast(err instanceof Error ? err.message : "无法读取场景");
    return false;
  }
}

const config = [
  ["fleet", "车辆数", "辆", 1, 6, 1],
  ["capacity", "单车容量", "件", 1, 100, 1],
  ["service", "每站服务", "分钟", 1, 30, 1],
  ["end", "班次时长", "分钟", 1, 720, 5],
] as const;
const bridges = [
  ["north", "北桥"],
  ["central", "中桥"],
  ["south", "南桥"],
] as const;

function makeSettings() {
  for (const [key, title, unit, min, max, step] of config) {
    const body = add(el("parameters"), "div", "param");
    const label = add(body, "label", "", title);
    label.setAttribute("for", key);
    add(label, "small", "", unit);
    const row = add(body, "div", "stepper");
    const less = add(row, "button", "", "−") as HTMLButtonElement;
    const field = add(row, "input", "") as HTMLInputElement;
    const more = add(row, "button", "", "+") as HTMLButtonElement;
    field.id = key;
    field.type = "number";
    field.min = String(min);
    field.max = String(max);
    field.step = "1";
    less.setAttribute("aria-label", "减少" + title);
    more.setAttribute("aria-label", "增加" + title);
    const set = (value: number) => {
      if (!Number.isInteger(value) || value < min || value > max) {
        field.value = String(scenario[key]);
        toast(title + "应为 " + min + " 至 " + max + " 的整数");
        return;
      }
      if (value !== scenario[key]) evaluate({ ...scenario, [key]: value });
    };
    field.onchange = () => set(field.valueAsNumber);
    field.onkeydown = (e) => {
      if (e.key === "Enter") field.blur();
    };
    less.onclick = () => set(Math.max(min, scenario[key] - step));
    more.onclick = () => set(Math.min(max, scenario[key] + step));
  }
  for (const [id, title] of bridges) {
    const item = add(el("bridges"), "button", "");
    item.id = id;
    item.onclick = () => {
      const closed = new Set<Bridge>(scenario.closed);
      if (closed.has(id)) closed.delete(id);
      else closed.add(id);
      evaluate({ ...scenario, closed: [...closed] });
    };
    item.title = "切换" + title + "的通行状态";
  }
}

function refreshControls() {
  for (const [key, , , min, max] of config) {
    const field = input(key);
    field.value = String(scenario[key]);
    (field.previousElementSibling as HTMLButtonElement).disabled = scenario[key] <= min;
    (field.nextElementSibling as HTMLButtonElement).disabled = scenario[key] >= max;
  }
  for (const [id, title] of bridges) {
    const closed = scenario.closed.includes(id);
    button(id).innerHTML = icon(closed ? "close" : "bridge") + title;
    button(id).setAttribute("aria-pressed", String(closed));
    button(id).setAttribute("aria-label", title + (closed ? "已封闭" : "可通行"));
  }
  for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-method]")) {
    btn.hidden = btn.dataset.method === "exact" && !result.exact;
    btn.setAttribute("aria-pressed", String(method === btn.dataset.method));
  }
}

function summary(plan: Plan) {
  el("method-label").textContent = methods[method];
  const status = el("status"),
    total = scenario.stops.length;
  status.textContent = plan.unserved.length ? plan.unserved.length + " 站未分配" : "全部可送达";
  status.classList.toggle("partial", Boolean(plan.unserved.length));
  el("distance").textContent = km(plan.meters);
  el("served").textContent = String(plan.served);
  el("total").textContent = " / " + total;
  el("finish").textContent = plan.routes.length ? clock(plan.finish) : "—";
  const diff = el("difference");
  const base = result.baseline;
  const saved = base.meters - plan.meters;
  let message = "";
  if (method === "baseline") message = "每次选最近的可行站点，依次派车。";
  else if (plan.served !== base.served)
    message = "比就近派送多送 " + (plan.served - base.served) + " 站。";
  else if (saved > 0)
    message =
      "比就近派送少跑 " + km(saved) + " km，节省 " + ((saved * 100) / base.meters).toFixed(1) + "%";
  else if (plan.routes.length < base.routes.length)
    message = "里程相同，比就近派送少用 " + (base.routes.length - plan.routes.length) + " 辆车。";
  else message = "送达站点数和里程与就近派送相同。";
  diff.classList.toggle(
    "neutral",
    method === "baseline" || (saved === 0 && plan.served === base.served),
  );
  diff.textContent = message;
  const optimal = result.exact,
    improved = result.optimized;
  el("certificate").textContent = optimal
    ? optimal.served === improved.served &&
      optimal.meters === improved.meters &&
      optimal.routes.length === improved.routes.length
      ? "已核验。优化方案与精确解的送达数、里程和用车数相同。"
      : "精确解可送达 " +
        optimal.served +
        " 站，行驶 " +
        km(optimal.meters) +
        " km，用车 " +
        optimal.routes.length +
        " 辆。"
    : "点击编号编辑站点，8 站以内可对照精确解。";
}

function linkStop(target: HTMLElement, stop: Stop, detail: string) {
  const item = add(target, "button", "stop-link");
  add(item, "b", "", pad(stop.id));
  add(item, "span", "", stop.name);
  add(item, "small", "", detail);
  item.onclick = () => editStop(stop.id);
}

function showVehicle(vehicle: number | null) {
  active = vehicle;
  showRoutes(getPlan());
  city.animate(minute);
  drawLanes(getPlan());
}

function routeEntry(r: Route) {
  const row = add(el("routes"), "div", "vehicle");
  row.style.setProperty("--route", color(r));
  const item = add(row, "button", "route-summary");
  item.setAttribute("aria-pressed", String(active === r.vehicle));
  add(item, "span", "truck").innerHTML = icon("truck");
  const body = add(item, "span", "route-info"),
    top = add(body, "span", "row-heading");
  add(top, "b", "", "车辆 " + pad(r.vehicle));
  add(top, "b", "", km(r.meters) + " km");
  const details = add(body, "span", "route-details");
  add(details, "span", "", r.visits.length + " 站 · " + r.load + "/" + scenario.capacity + " 件");
  add(details, "span", "", clock(r.finish) + " 回仓");
  add(add(body, "span", "occupancy"), "span", "").style.width =
    String((100 * r.load) / scenario.capacity) + "%";
  item.onclick = () => showVehicle(active === r.vehicle ? null : r.vehicle);
  if (active === r.vehicle) {
    for (const visit of r.visits) linkStop(row, findStop(visit.id), clock(visit.start));
  }
}

function showRoutes(plan: Plan) {
  const notes = new Map<number, string>();
  el("routes").replaceChildren();
  button("show-all").disabled = active === null;
  for (const r of plan.routes) {
    routeEntry(r);
    for (const visit of r.visits) {
      const stop = findStop(visit.id);
      notes.set(
        stop.id,
        stop.id +
          " · " +
          stop.name +
          "　" +
          stop.load +
          " 件\n车辆 " +
          pad(r.vehicle) +
          "　" +
          clock(visit.start) +
          " 开始服务\n时间窗 " +
          clock(stop.open) +
          " – " +
          clock(stop.close),
      );
    }
  }
  const missed = el("missed");
  missed.hidden = !plan.unserved.length;
  missed.replaceChildren();
  if (plan.unserved.length) {
    add(missed, "h3", "", "未分配 · " + plan.unserved.length + " 站");
    for (const miss of plan.unserved) {
      const stop = findStop(miss.id);
      linkStop(missed, stop, reason[miss.reason]);
      notes.set(stop.id, stop.name + "　" + stop.load + " 件\n" + reason[miss.reason]);
    }
  }
  city.render(scenario, plan, result.roads, active, notes);
}

function drawLanes(plan: Plan) {
  const lanes = el("lanes"),
    ticks = el("ticks"),
    length = plan.finish || 1;
  lanes.replaceChildren();
  ticks.replaceChildren();
  for (const route of plan.routes) {
    const row = add(lanes, "div", "lane");
    row.style.setProperty("--route", color(route));
    row.style.opacity = active === null || route.vehicle === active ? "1" : ".25";
    add(row, "span", "run").style.width = (100 * route.finish) / length + "%";
    for (const v of route.visits) {
      const service = add(row, "span", "");
      service.style.left = (100 * v.start) / length + "%";
      service.style.width = (100 * (v.leave - v.start)) / length + "%";
    }
  }
  for (let i = 0; i <= 4; i++) add(ticks, "span", "", clock(Math.round((length * i) / 4)));
  button("play").disabled = !plan.finish;
  input("scrub").disabled = !plan.finish;
  input("scrub").max = String(length);
}

function seek(t: number) {
  const plan = getPlan();
  minute = Math.min(t, plan.finish);
  city.animate(minute);
  el("clock").textContent = clock(minute);
  const complete = plan.routes.reduce(
    (count, r) => count + r.visits.filter((v) => v.leave <= minute).length,
    0,
  );
  el("progress").textContent = complete + " / " + scenario.stops.length + " 已送达";
  input("scrub").value = String(minute);
  input("scrub").setAttribute("aria-valuetext", clock(minute));
}

function pause() {
  playing = false;
  window.cancelAnimationFrame(frame);
  button("play").innerHTML = icon("play");
  button("play").setAttribute("aria-label", "播放配送过程");
}

function tick(now: number) {
  if (!playing) return;
  seek(minute + ((now - previous) * Number(select("speed").value)) / 1000);
  previous = now;
  if (minute >= getPlan().finish) pause();
  else frame = window.requestAnimationFrame(tick);
}

function render() {
  pause();
  const plan = getPlan();
  refreshControls();
  summary(plan);
  showRoutes(plan);
  drawLanes(plan);
  seek(0);
}

function placingMode(value: "new" | Stop | null) {
  placing = value;
  city.setSelecting(Boolean(value));
  el("map-hint").hidden = !value;
  el("map-hint").textContent =
    (value === "new" ? "点击路口添加站点" : "点击路口移动站点") + "，按 Esc 取消";
  button("add").setAttribute("aria-pressed", String(Boolean(value)));
  button("add").querySelector("span")!.textContent = value ? "取消选点" : "添加站点";
}

function editStop(id: number) {
  if (placing) return;
  openEditor({ ...findStop(id) });
}

function placeStop(at: Point) {
  const current = placing;
  placingMode(null);
  if (!current) return;
  if (current !== "new") {
    openEditor({ ...current, at });
    return;
  }
  let id = 1;
  const ids = new Set(scenario.stops.map((stop) => stop.id));
  while (ids.has(id)) id++;
  openEditor({ id, at, name: "配送点 " + pad(id), load: 1, open: 0, close: scenario.end });
}

function openEditor(stop: Stop) {
  pause();
  editing = stop;
  el("hover").hidden = true;
  const isNew = !scenario.stops.some((x) => x.id === stop.id);
  el("edit-heading").textContent = (isNew ? "添加站点 " : "编辑站点 ") + pad(stop.id);
  const route = getPlan().routes.find((r) => r.visits.some((v) => v.id === stop.id));
  const visit = route?.visits.find((v) => v.id === stop.id);
  const missed = getPlan().unserved.find((m) => m.id === stop.id);
  el("itinerary").textContent =
    visit && route
      ? "当前排班　车辆 " +
        pad(route.vehicle) +
        " · " +
        clock(visit.arrival) +
        " 到达，" +
        clock(visit.start) +
        " 开始，" +
        clock(visit.leave) +
        " 离开"
      : missed
        ? reason[missed.reason]
        : "保存后自动重新规划路线。";
  input("stop-name").value = stop.name;
  input("stop-load").value = String(stop.load);
  input("stop-open").value = clock(stop.open);
  input("stop-close").value = clock(stop.close);
  el("coordinates").textContent = "(" + stop.at.x + ", " + stop.at.y + ")";
  el("form-error").textContent = "";
  button("delete").hidden = isNew || scenario.stops.length === 1;
  dialog("editor").showModal();
}

function getEdit() {
  if (!editing) return null;
  const name = input("stop-name").value.trim();
  const open = parseClock(input("stop-open").value);
  const close = parseClock(input("stop-close").value);
  const load = input("stop-load").valueAsNumber;
  if (!name || !el<HTMLFormElement>("stop-form").checkValidity() || open > close) {
    el("form-error").textContent = "请填写有效名称、件数和时间窗，最晚时间不能早于最早时间。";
    return null;
  }
  return { ...editing, name, open, close, load };
}

function download(name: string, content: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportCsv() {
  const rows: (string | number)[][] = [
    ["车辆", "站点编号", "名称", "件数", "到达", "开始", "离开", "备注"],
  ];
  for (const route of getPlan().routes)
    for (const v of route.visits) {
      const stop = findStop(v.id);
      rows.push([
        route.vehicle,
        v.id,
        stop.name,
        stop.load,
        clock(v.arrival),
        clock(v.start),
        clock(v.leave),
        "",
      ]);
    }
  for (const m of getPlan().unserved) {
    const stop = findStop(m.id);
    rows.push(["", m.id, stop.name, stop.load, "", "", "", reason[m.reason]]);
  }
  const cell = (value: string | number) => {
    const text = String(value);
    const safe = /^\s*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  download(
    "bridge-route.csv",
    "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n"),
    "text/csv;charset=utf-8",
  );
}

button("save-scene").onclick = () => download("scenario.json", JSON.stringify(scenario, null, 2));
button("save-report").onclick = () =>
  download("routes.json", JSON.stringify({ scenario, method, ...result }, null, 2));
button("save-csv").onclick = exportCsv;
button("import").onclick = () => input("file").click();
input("file").onchange = async () => {
  const file = input("file").files?.[0];
  input("file").value = "";
  if (!file) return;
  try {
    if (file.size > 256 * 1024) throw new Error("文件不能超过 256 KiB");
    const loaded: unknown = JSON.parse(await file.text());
    if (!loaded || typeof loaded !== "object" || Array.isArray(loaded))
      throw new Error("需要 JSON 场景对象");
    const next = ("scenario" in loaded ? loaded.scenario : loaded) as Scenario;
    if (
      !next ||
      Array.isArray(next) ||
      !Array.isArray(next.stops) ||
      Array.isArray(next.depot) ||
      next.stops.some((s) => !s || Array.isArray(s) || Array.isArray(s.at))
    ) {
      throw new Error("场景中需要仓库和站点对象");
    }
    if (!evaluate(next)) return;
    initial = structuredClone(next);
    selectedScene.querySelector('[value="imported"]')?.remove();
    selectedScene.add(new Option(initial.name + "（导入）", "imported"));
    selectedScene.value = "imported";
    examples[builtins.length] = initial;
    city.reset();
    toast("已导入 " + initial.stops.length + " 个站点");
  } catch (err) {
    toast(
      err instanceof Error && !(err instanceof SyntaxError)
        ? err.message
        : "无法读取 JSON，请检查文件格式",
    );
  }
};

button("export").onclick = (e) => {
  e.stopPropagation();
  el("downloads").hidden = !el("downloads").hidden;
  button("export").setAttribute("aria-expanded", String(!el("downloads").hidden));
};
function closeMenu() {
  el("downloads").hidden = true;
  button("export").setAttribute("aria-expanded", "false");
}
document.addEventListener("click", closeMenu);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    placingMode(null);
    closeMenu();
  }
});
button("play").onclick = () => {
  if (playing) {
    pause();
    return;
  }
  if (minute >= getPlan().finish) seek(0);
  playing = true;
  previous = performance.now();
  button("play").innerHTML = icon("pause");
  button("play").setAttribute("aria-label", "暂停配送过程");
  frame = window.requestAnimationFrame(tick);
};
input("scrub").oninput = () => {
  pause();
  seek(input("scrub").valueAsNumber);
};
button("help").onclick = () => {
  pause();
  dialog("guide").showModal();
};
button("show-all").onclick = () => showVehicle(null);
button("reset").onclick = () => {
  method = "optimized";
  evaluate(structuredClone(initial));
  city.reset();
};
selectedScene.onchange = () => {
  initial = examples[selectedScene.selectedIndex];
  method = "optimized";
  evaluate(structuredClone(initial));
  city.reset();
};
for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-method]")) {
  btn.onclick = () => {
    method = btn.dataset.method as Method;
    active = null;
    placingMode(null);
    render();
  };
}
button("add").onclick = () => {
  if (placing) {
    placingMode(null);
    return;
  }
  if (scenario.stops.length >= 40) {
    toast("本场景已达到 40 站上限");
    return;
  }
  pause();
  placingMode("new");
};
button("delete").onclick = () => {
  if (editing && evaluate({ ...scenario, stops: scenario.stops.filter((s) => s.id !== editing!.id) }))
    dialog("editor").close();
};
button("move").onclick = () => {
  const updated = getEdit();
  if (updated) {
    dialog("editor").close();
    placingMode(updated);
  }
};
button("close-edit").onclick = () => dialog("editor").close();
el<HTMLFormElement>("stop-form").onsubmit = (e) => {
  e.preventDefault();
  const updated = getEdit();
  if (!updated) return;
  const stops = [...scenario.stops];
  const index = stops.findIndex((x) => x.id === updated.id);
  if (index === -1) stops.push(updated);
  else stops[index] = updated;
  if (evaluate({ ...scenario, stops })) dialog("editor").close();
};
makeSettings();
render();
