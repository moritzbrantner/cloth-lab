import { expect, test } from "bun:test";

import contract from "../../../.performance/contract.json";
import { browserName, workloadTexts, workloads } from "../../lib/benchmarks";

test("the page explains every declared workload and charts only declared counters", () => {
  const ids = workloads.map(({ id }) => id);
  expect(contract.scenarios.map(({ id }) => id)).toEqual(ids);
  expect(Object.keys(workloadTexts)).toEqual(ids);
  for (const scenario of contract.scenarios) {
    const declared = scenario.metrics.map(({ name }) => name);
    const charted = workloadTexts[scenario.id]!.charts.flatMap(({ series }) => series);
    // `possible_pairs` is the size of the problem, not a cost.
    expect([...declared, "possible_pairs"]).toEqual(
      expect.arrayContaining(charted.map(({ counter }) => counter)),
    );
  }
});

test("measured times name the browser", () => {
  const chrome = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36";
  expect(browserName(`Mozilla/5.0 (X11; Linux x86_64) ${chrome}`)).toBe("Chrome 150 on Linux");
  expect(browserName(`Mozilla/5.0 (Windows NT 10.0) ${chrome} Edg/150.0.0.0`)).toBe(
    "Edge 150 on Windows",
  );
  expect(
    browserName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/26.1 Safari/605.1.15"),
  ).toBe("Safari 26 on Mac OS");
  expect(browserName("something else")).toBe("an unknown browser on an unknown system");
});

test("each workload says what its counts show", () => {
  const sentences = workloads.map(({ id, results }) =>
    workloadTexts[id]!.conclusion(results[0]!, results.at(-1)!),
  );
  expect(sentences[0]).toContain("from 337 mm to 16 mm, for 32 times the work");
  expect(sentences[1]).toContain("5 times the points per side cost 31 times the corrections");
  expect(sentences[2]).toContain("1 in 691 pairs");
});
