import { type SnapshotFrom, setup } from "xstate";

/**
 * What a visitor can do and what they must then see, written by hand. It imports
 * nothing from the site, so a wrong page cannot make its own expectation wrong.
 */

type Shown =
  | { heading: string; garment: string; fabric: string; obstacle: string; mannequin: boolean }
  | { heading: string; pressed: string; charts: string[]; last: string[] }
  | { heading: string };

const lab = (garment: string, fabric: string): Shown => ({
  heading: "Pull, pin and drape a garment",
  garment,
  fabric,
  obstacle: garment === "sheet" ? "capsule" : "none",
  mannequin: garment !== "sheet",
});
const benchmarks = (pressed: string, charts: string[], last: string[]): Shown => ({
  heading: "What the solver costs",
  pressed,
  charts,
  last,
});

/** Every address in the site. `last` is the final table row. */
export const addresses: Record<string, Shown> = {
  "/": lab("t-shirt", "cotton-like"),
  "/?garment=sheet": lab("sheet", "cotton-like"),
  "/?fabric=denim-like": lab("t-shirt", "denim-like"),
  "/?garment=sheet&fabric=denim-like": lab("sheet", "denim-like"),
  "/reference/": { heading: "One recorded run" },
  "/benchmarks/": benchmarks("Solver passes", ["Stretch", "Work"], ["32", "16.3", "3,888,000"]),
  "/benchmarks/?workload=drape": benchmarks(
    "Finer cloth",
    ["Work", "Contact"],
    ["40", "4,380,480"],
  ),
  "/benchmarks/?workload=layers": benchmarks(
    "Self collision",
    ["Point and triangle pairs"],
    ["22", "409,812,480"],
  ),
};

type Select = { type: "SELECT"; control: "Garment" | "Fabric"; value: string };
export type Event =
  | { type: "OPEN"; link: string; to: string }
  | { type: "WORKLOAD"; button: string; to: string }
  | Select
  | { type: "PAUSE" | "STEP" | "PLAY" | "RUN" | "BACK" | "FORWARD" | "RELOAD" };

export const events: Event[] = [
  { type: "OPEN", link: "Garments", to: "/" },
  { type: "OPEN", link: "Reference run", to: "/reference/" },
  { type: "OPEN", link: "Benchmarks", to: "/benchmarks/" },
  { type: "SELECT", control: "Garment", value: "t-shirt" },
  { type: "SELECT", control: "Garment", value: "sheet" },
  { type: "SELECT", control: "Fabric", value: "cotton-like" },
  { type: "SELECT", control: "Fabric", value: "denim-like" },
  { type: "WORKLOAD", button: "Solver passes", to: "/benchmarks/" },
  { type: "WORKLOAD", button: "Finer cloth", to: "/benchmarks/?workload=drape" },
  { type: "WORKLOAD", button: "Self collision", to: "/benchmarks/?workload=layers" },
  { type: "PAUSE" },
  { type: "STEP" },
  { type: "PLAY" },
  { type: "RUN" },
  { type: "BACK" },
  { type: "FORWARD" },
  { type: "RELOAD" },
];

/** Longest history the model follows. */
const depth = 4;

type Context = { history: string[]; at: number; paused: boolean; ran: boolean };
const address = ({ history, at }: Context) => history[at]!;
const path = (to: string) => to.split("?")[0]!;

function selected(from: string, { control, value }: Select): string {
  const shown = addresses[from] as { garment: string; fabric: string };
  const next = { ...shown, [control.toLowerCase()]: value };
  return Object.entries(addresses).find(
    ([, entry]) =>
      "garment" in entry && entry.garment === next.garment && entry.fabric === next.fabric,
  )![0];
}

function visit(context: Context, to: string): Context {
  if (to === address(context)) return context;
  const history = [...context.history.slice(0, context.at + 1), to];
  return arrive({ ...context, history }, history.length - 1);
}

/** A pause outlives a change of garment, but not leaving the page. */
function arrive(context: Context, at: number): Context {
  const samePage = path(context.history[at]!) === path(address(context));
  return { ...context, at, paused: context.paused && samePage, ran: false };
}

const site = setup({ types: { context: {} as Context, events: {} as Event } });
const move = (next: (context: Context, event: Event) => Context) =>
  site.assign(({ context, event }) => next(context, event));
const to = (event: Event) => ("to" in event ? event.to : "");
const roomFor = (context: Context, next: string) =>
  next === address(context) || context.at + 1 < depth;
const onLab = (context: Context) => path(address(context)) === "/";
const onBenchmarks = (context: Context) => path(address(context)) === "/benchmarks/";

export const machine = site.createMachine({
  context: { history: ["/"], at: 0, paused: false, ran: false },
  on: {
    OPEN: {
      guard: ({ context, event }) => roomFor(context, event.to),
      actions: move((context, event) => visit(context, to(event))),
    },
    SELECT: {
      guard: ({ context, event }) => {
        if (!onLab(context)) return false;
        const next = selected(address(context), event);
        return next !== address(context) && roomFor(context, next);
      },
      actions: move((context, event) =>
        visit(context, selected(address(context), event as Select)),
      ),
    },
    WORKLOAD: {
      guard: ({ context, event }) => onBenchmarks(context) && roomFor(context, event.to),
      actions: move((context, event) => visit(context, to(event))),
    },
    PAUSE: {
      guard: ({ context }) => onLab(context) && !context.paused,
      actions: move((context) => ({ ...context, paused: true })),
    },
    STEP: {
      guard: ({ context }) => context.paused,
      // XState only offers events that do something.
      actions: move((context) => ({ ...context })),
    },
    PLAY: {
      guard: ({ context }) => context.paused,
      actions: move((context) => ({ ...context, paused: false })),
    },
    RUN: {
      guard: ({ context }) => onBenchmarks(context) && !context.ran,
      actions: move((context) => ({ ...context, ran: true })),
    },
    BACK: {
      guard: ({ context }) => context.at > 0,
      actions: move((context) => arrive(context, context.at - 1)),
    },
    FORWARD: {
      guard: ({ context }) => context.at + 1 < context.history.length,
      actions: move((context) => arrive(context, context.at + 1)),
    },
    RELOAD: { actions: move((context) => ({ ...context, paused: false, ran: false })) },
  },
});

export type State = SnapshotFrom<typeof machine>;
export const addressOf = (state: State) => address(state.context);
/** What the visitor sees, without the history behind it. */
export const screenOf = ({ context }: State) =>
  address(context) + (context.paused ? " paused" : "") + (context.ran ? " after a run" : "");
