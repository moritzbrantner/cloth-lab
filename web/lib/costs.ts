import committed from "../../.performance/results.json";
import { runWorkload } from "./simulation";

export type Counter =
  | "point_steps"
  | "constraint_solves"
  | "contact_projections"
  | "possible_pairs"
  | "broad_phase_pairs"
  | "narrow_phase_tests"
  | "self_collision_projections"
  | "stretch_error_um";
export type Row = { size: number } & Record<Counter, number>;
export type Workload = { id: string; seed: number | null; results: Row[] };
export type Series = { counter: Counter; label: string };
export type Chart = { title: string; description: string; logarithmic?: true; series: Series[] };

/** The committed results that CI reproduces exactly. */
export const workloads: Workload[] = committed;

export const workloadTexts: Record<
  string,
  { label: string; description: string; size: string; charts: Chart[] }
> = {
  passes: {
    label: "Solver passes",
    description: "A sheet of 256 points hangs from two corners for 90 steps.",
    size: "Passes per step",
    charts: [
      {
        title: "Stretch",
        description:
          "The most any thread became longer than it should be, in millimetres. Threads are 67 mm long.",
        series: [{ counter: "stretch_error_um", label: "Largest stretch" }],
      },
      {
        title: "Work",
        description: "Corrections of a single thread or fold.",
        series: [{ counter: "constraint_solves", label: "Corrections" }],
      },
    ],
  },
  drape: {
    label: "Finer cloth",
    description: "One square metre of cloth falls on a ball for 60 steps, 8 passes each.",
    size: "Points per side",
    charts: [
      {
        title: "Work",
        description: "Corrections of a single thread or fold.",
        series: [{ counter: "constraint_solves", label: "Corrections" }],
      },
      {
        title: "Contact",
        description: "Points moved back to the surface of the ball.",
        series: [{ counter: "contact_projections", label: "Contacts" }],
      },
    ],
  },
  layers: {
    label: "Self collision",
    description: "Two sheets fall on a ball for 30 steps and must not pass through each other.",
    size: "Points per side",
    charts: [
      {
        title: "Point and triangle pairs",
        description:
          "The sweep from rust-kernels drops nearly all pairs before any exact distance is computed. Each line on the scale is a hundred times the one below.",
        logarithmic: true,
        series: [
          { counter: "possible_pairs", label: "All pairs" },
          { counter: "broad_phase_pairs", label: "After the sweep" },
          { counter: "narrow_phase_tests", label: "Exact tests" },
        ],
      },
    ],
  },
};

/** What a counter reads as: lengths in millimetres, everything else as it is. */
export const shown = (row: Row, counter: Counter) =>
  counter === "stretch_error_um" ? row[counter] / 1000 : row[counter];

/** Smallest 1, 2, 3 or 5 times a power of ten that covers the value. */
export function niceMaximum(value: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(1, value)));
  return [1, 2, 3, 5, 10].map((step) => step * power).find((candidate) => candidate >= value)!;
}

export type LiveRow = { size: number; milliseconds: number; matches: boolean };

/** Runs a workload in this browser and compares every counter with the committed one. */
export async function runHere(workload: Workload, onRow: (row: LiveRow) => void) {
  for (const row of workload.results) {
    const { milliseconds, counters } = await runWorkload(workload.id, row.size);
    const names = Object.keys(row).filter((name) => name !== "size") as Counter[];
    onRow({
      size: row.size,
      milliseconds,
      matches: names.every((name) => counters.get(name) === row[name]),
    });
  }
}

/** Browser and system, as a caption for measured times. */
export function browserName(agent: string): string {
  const [, name, version] = /(Firefox|Edg|OPR|Chrome|Version)\/(\d+)/.exec(
    agent.replace(/Chrome(?=.*(Edg|OPR)\/)/, ""),
  ) ?? [null, "an unknown browser", ""];
  const names: Record<string, string> = { Edg: "Edge", OPR: "Opera", Version: "Safari" };
  const system = /Android|iPhone|iPad|Windows|Mac OS|Linux/.exec(agent)?.[0] ?? "an unknown system";
  return `${names[name!] ?? name} ${version} on ${system}`.replace("  ", " ");
}
