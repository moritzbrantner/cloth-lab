"use client";

import { ChartLines } from "@moritzbrantner/charts/plain";
import { Table, type TableColumnDef } from "@moritzbrantner/tables/table";
import { Button } from "@moritzbrantner/ui/components/stable/button";
import {
  PageContent,
  PageDescription,
  PageHeader,
  PageTitle,
  SectionGrid,
  Surface,
  SurfaceContent,
  SurfaceDescription,
  SurfaceHeader,
  SurfaceTitle,
} from "@moritzbrantner/ui/shell";
import { Suspense, useState } from "react";

import {
  type Counter,
  type LiveRow,
  type Row,
  type Workload,
  browserName,
  runHere,
  shown,
  workloadTexts,
  workloads,
} from "../lib/benchmarks";
import { useQuery } from "../lib/query";

const source = "https://github.com/moritzbrantner/cloth-lab/blob/main/src/workloads.rs";
const number = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const milliseconds = (row: LiveRow) => `${number.format(row.milliseconds)} ms`;
const unit = (counter: Counter) => (counter === "stretch_error_um" ? " mm" : "");

export function Benchmarks() {
  return (
    <Suspense fallback={<BenchmarkView show={() => {}} />}>
      <LinkedBenchmarks />
    </Suspense>
  );
}

function LinkedBenchmarks() {
  const [query, setQuery] = useQuery();
  return (
    <BenchmarkView id={query.get("workload")} show={(workload) => setQuery({ workload }, "push")} />
  );
}

function BenchmarkView({ id, show }: { id?: string | null; show(id: string | undefined): void }) {
  const workload = workloads.find((entry) => entry.id === id) ?? workloads[0]!;
  const texts = workloadTexts[workload.id]!;
  return (
    <PageContent className="grid-cols-1">
      <PageHeader>
        <div className="grid gap-1">
          <PageTitle>What the solver costs</PageTitle>
          <PageDescription>
            How much work the solver does in three tests. These are exact counts, not timings, so
            they are the same on every device.
          </PageDescription>
        </div>
      </PageHeader>
      <div role="group" aria-label="Workload" className="flex flex-wrap gap-2">
        {workloads.map((entry) => (
          <Button
            key={entry.id}
            variant={entry === workload ? "default" : "outline"}
            aria-pressed={entry === workload}
            onClick={() => show(entry === workloads[0] ? undefined : entry.id)}
          >
            {workloadTexts[entry.id]!.label}
          </Button>
        ))}
      </div>
      <div className="grid max-w-3xl gap-1">
        <p className="font-medium">
          {texts.conclusion(workload.results[0]!, workload.results.at(-1)!)}
        </p>
        <p className="text-sm text-muted-foreground">{texts.description}</p>
      </div>
      <SectionGrid columns={texts.charts.length > 1 ? "two" : "one"}>
        {texts.charts.map((chart) => (
          <Surface key={chart.title} aria-label={chart.title} className="grid content-start gap-4">
            <SurfaceHeader>
              <SurfaceTitle>{chart.title}</SurfaceTitle>
              <SurfaceDescription>{chart.description}</SurfaceDescription>
            </SurfaceHeader>
            <SurfaceContent className={texts.charts.length > 1 ? undefined : "max-w-3xl"}>
              <ChartLines
                ariaLabel={`${chart.title} by ${texts.size.toLowerCase()}. The table below has every value.`}
                formatValue={(value) => number.format(value) + unit(chart.series[0]!.counter)}
                series={chart.series.map(({ counter, label }) => ({
                  id: counter,
                  label,
                  points: workload.results.map((row) => ({ x: row.size, y: shown(row, counter) })),
                }))}
                xLabel={texts.size}
                yScale={chart.logarithmic ? "log" : "linear"}
              />
            </SurfaceContent>
          </Surface>
        ))}
      </SectionGrid>
      <CountTable key={workload.id} workload={workload} />
      <p className="text-sm text-muted-foreground">
        <a className="inline-flex min-h-10 items-center underline" href={source}>
          Read the source of these tests
        </a>
      </p>
    </PageContent>
  );
}

function CountTable({ workload }: { workload: Workload }) {
  const [live, setLive] = useState<LiveRow[]>([]);
  const [running, setRunning] = useState(false);
  const [problem, setProblem] = useState(false);
  const texts = workloadTexts[workload.id]!;
  const columns: TableColumnDef<Row>[] = [
    { id: "size", header: texts.size, accessor: "size" },
    ...texts.charts
      .flatMap((chart) => chart.series)
      .map(({ counter, label }): TableColumnDef<Row> => ({
        id: counter,
        header: unit(counter) ? `${label} (mm)` : label,
        accessor: (row) => shown(row, counter),
        align: "end",
        cell: ({ value }) => number.format(Number(value)),
      })),
    {
      id: "time",
      header: "Time here",
      accessor: (_, index) => live[index]?.milliseconds,
      align: "end",
      cell: ({ value }) => (value === undefined ? "not run" : `${number.format(Number(value))} ms`),
    },
  ];
  const run = async () => {
    setLive([]);
    setProblem(false);
    setRunning(true);
    try {
      await runHere(workload, (row) => setLive((rows) => [...rows, row]));
    } catch {
      setProblem(true);
    }
    setRunning(false);
  };
  const done = live.length === workload.results.length;
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <Button disabled={running} onClick={run}>
          Run in this browser
        </Button>
        <p role="status" className="text-sm">
          {problem
            ? "The solver could not run here."
            : running
              ? `Running ${Math.min(live.length + 1, workload.results.length)} of ${workload.results.length}`
              : !done
                ? null
                : live.every((row) => row.matches)
                  ? "Every count matches."
                  : "Some counts differ from the committed ones."}
        </p>
      </div>
      <p className="text-sm text-muted-foreground">
        {done
          ? `One run took ${milliseconds(live[0]!)} to ${milliseconds(live.at(-1)!)}, measured once in ${browserName(navigator.userAgent)}.`
          : "This repeats every row with the solver on your device, compares the counts and measures the time."}
      </p>
      <Table
        ariaLabel="All counts"
        columns={columns}
        density="compact"
        rowKey="size"
        rows={workload.results}
      />
    </div>
  );
}
