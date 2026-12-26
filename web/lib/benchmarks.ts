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

const number = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const times = (first: Row, last: Row, counter: keyof Row) =>
  number.format(last[counter] / first[counter]);
const millimetres = (row: Row) => number.format(row.stretch_error_um / 1000);

export const workloadTexts: Record<
  string,
  {
    label: string;
    description: string;
    /** What the counts show, in one sentence with numbers from the committed results. */
    conclusion(first: Row, last: Row): string;
    size: string;
    charts: Chart[];
  }
> = {
  passes: {
    label: "Solver passes",
    description: "A sheet of 256 points hangs from two corners for 90 steps.",
    conclusion: (first, last) =>
      `More passes keep the cloth from stretching: with ${last.size} instead of ${first.size}, the largest stretch falls from ${millimetres(first)} mm to ${millimetres(last)} mm, for ${times(first, last, "constraint_solves")} times the work.`,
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
    conclusion: (first, last) =>
      `Work grows with the number of points: ${times(first, last, "size")} times the points per side cost ${times(first, last, "constraint_solves")} times the corrections.`,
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
    conclusion: (_, last) =>
      `Only about 1 in ${number.format(last.possible_pairs / last.narrow_phase_tests)} pairs of a point and a triangle needs an exact test at ${last.size} points per side.`,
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

/** What a counter reads as: lengths in millimetres with one decimal, everything else as it is. */
export const shown = (row: Row, counter: Counter) =>
  counter === "stretch_error_um" ? Math.round(row[counter] / 100) / 10 : row[counter];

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
