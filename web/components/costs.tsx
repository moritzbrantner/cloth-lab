"use client";

import { Button } from "@moritzbrantner/ui/components/stable/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@moritzbrantner/ui/components/stable/table";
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
  type LiveRow,
  type Workload,
  browserName,
  runHere,
  shown,
  workloadTexts,
  workloads,
} from "../lib/costs";
import { useQuery } from "../lib/query";
import { CostChart, number } from "./cost-chart";

const source = "https://github.com/moritzbrantner/cloth-lab/blob/main/src/workloads.rs";

export function Costs() {
  return (
    <Suspense fallback={<CostView show={() => {}} />}>
      <LinkedCosts />
    </Suspense>
  );
}

function LinkedCosts() {
  const [query, setQuery] = useQuery();
  return (
    <CostView id={query.get("workload")} show={(workload) => setQuery({ workload }, "push")} />
  );
}

function CostView({ id, show }: { id?: string | null; show(id: string | undefined): void }) {
  const workload = workloads.find((entry) => entry.id === id) ?? workloads[0]!;
  const texts = workloadTexts[workload.id]!;
  return (
    <PageContent className="grid-cols-1">
      <PageHeader>
        <div className="grid gap-1">
          <PageTitle>What the solver costs</PageTitle>
          <PageDescription>
            Exact counts, not timings. Every change to the solver must reproduce them or explain the
            difference.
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
      <p>{texts.description}</p>
      <SectionGrid columns={texts.charts.length > 1 ? "two" : "one"}>
        {texts.charts.map((chart) => (
          <Surface key={chart.title} aria-label={chart.title} className="grid content-start gap-4">
            <SurfaceHeader>
              <SurfaceTitle>{chart.title}</SurfaceTitle>
              <SurfaceDescription>{chart.description}</SurfaceDescription>
            </SurfaceHeader>
            <SurfaceContent className={texts.charts.length > 1 ? undefined : "max-w-3xl"}>
              <CostChart rows={workload.results} chart={chart} size={texts.size} />
            </SurfaceContent>
          </Surface>
        ))}
      </SectionGrid>
      <CostTable key={workload.id} workload={workload} />
      <p className="text-sm text-muted-foreground">
        <a className="underline" href={source}>
          Read the workloads
        </a>
      </p>
    </PageContent>
  );
}

function CostTable({ workload }: { workload: Workload }) {
  const [live, setLive] = useState<LiveRow[]>([]);
  const [running, setRunning] = useState(false);
  const [problem, setProblem] = useState(false);
  const texts = workloadTexts[workload.id]!;
  const columns = texts.charts.flatMap((chart) => chart.series);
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
              ? "Running"
              : !done
                ? null
                : live.every((row) => row.matches)
                  ? "Every count matches."
                  : "Some counts differ from the committed ones."}
        </p>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{texts.size}</TableHead>
              {columns.map(({ counter, label }) => (
                <TableHead key={counter} className="text-right">
                  {label}
                  {counter === "stretch_error_um" ? " (mm)" : ""}
                </TableHead>
              ))}
              <TableHead className="text-right">Time here</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {workload.results.map((row, index) => (
              <TableRow key={row.size} className="tabular-nums">
                <TableCell>{row.size}</TableCell>
                {columns.map(({ counter }) => (
                  <TableCell key={counter} className="text-right">
                    {number.format(shown(row, counter))}
                  </TableCell>
                ))}
                <TableCell className="text-right">
                  {live[index] ? `${number.format(live[index].milliseconds)} ms` : "not run"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {done ? (
        <p className="text-sm text-muted-foreground">
          Times measured once in {browserName(navigator.userAgent)}.
        </p>
      ) : null}
    </div>
  );
}
