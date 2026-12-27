export interface Point {
  x: number;
  y: number;
}
export type Bridge = "north" | "central" | "south";
export interface Stop {
  id: number;
  name: string;
  at: Point;
  load: number;
  open: number;
  close: number;
}
export interface Scenario {
  name: string;
  depot: Point;
  fleet: number;
  capacity: number;
  end: number;
  service: number;
  stops: Stop[];
  closed: Bridge[];
}
export interface Visit {
  id: number;
  path: Point[];
  arrival: number;
  start: number;
  leave: number;
}
export interface Route {
  vehicle: number;
  visits: Visit[];
  load: number;
  meters: number;
  finish: number;
  return_path: Point[];
}
export interface Miss {
  id: number;
  reason: "disconnected" | "oversize" | "window" | "shift" | "unassigned";
}
export interface Plan {
  routes: Route[];
  unserved: Miss[];
  meters: number;
  served: number;
  finish: number;
}
export interface Road {
  a: Point;
  b: Point;
  minutes: number;
}
export interface Report {
  baseline: Plan;
  optimized: Plan;
  exact: Plan | null;
  roads: Road[];
}
export type Method = "optimized" | "baseline" | "exact";

declare const SOLVER_WASM: string;
interface Wasm {
  memory: WebAssembly.Memory;
  reserve(size: number): number;
  calculate(): number;
  output_length(): number;
}

export function createSolver() {
  const module = new WebAssembly.Module(Uint8Array.from(atob(SOLVER_WASM), (c) => c.charCodeAt(0)));
  const wasm = new WebAssembly.Instance(module).exports as unknown as Wasm;
  const encoder = new TextEncoder(),
    decoder = new TextDecoder();
  return function solve(scenario: Scenario): Report {
    const input = encoder.encode(JSON.stringify(scenario));
    const ptr = wasm.reserve(input.length);
    if (!ptr) throw new Error("场景不能超过 256 KiB");
    new Uint8Array(wasm.memory.buffer, ptr, input.length).set(input);
    const out = wasm.calculate();
    // calculate may have grown memory, so always create a new view here.
    const bytes = new Uint8Array(wasm.memory.buffer, out, wasm.output_length());
    const report = JSON.parse(decoder.decode(bytes));
    if ("error" in report) throw new Error(report.error);
    return report as Report;
  };
}
