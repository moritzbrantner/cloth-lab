export const stepMs = 1000 / 60;
const maxStepsPerFrame = 4;
/** Solver time per picture. The rest is left for clicks and drawing. */
const stepBudgetMs = 30;

/** How many fixed steps are due. A slow frame drops time instead of stepping ever more. */
export function stepsDue(
  waitingMs: number,
  elapsedMs: number,
): { steps: number; waitingMs: number } {
  const total = waitingMs + Math.min(100, Math.max(0, elapsedMs));
  const steps = Math.min(maxStepsPerFrame, Math.floor(total / stepMs));
  const left = total - steps * stepMs;
  return { steps, waitingMs: steps === maxStepsPerFrame ? Math.min(left, stepMs) : left };
}

/** Runs the due steps, but stops early when they take too long. Returns the time per step. */
export function runSteps(steps: number, step: () => void, now = () => performance.now()): number {
  const start = now();
  let done = 0;
  while (done < steps && (done === 0 || now() - start < stepBudgetMs)) {
    step();
    done += 1;
  }
  return (now() - start) / Math.max(1, done);
}

/** Holds the latest value and tells the view and the readouts about it. */
export class Feed<T> {
  #listeners = new Set<() => void>();
  value: T | null = null;

  set(value: T) {
    this.value = value;
    for (const listener of this.#listeners) listener();
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
}
