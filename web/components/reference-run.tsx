"use client";

import { Button } from "@moritzbrantner/ui/components/stable/button";
import { Slider } from "@moritzbrantner/ui/components/stable/slider";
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
  Surface,
  SurfaceContent,
  SurfaceDescription,
  SurfaceHeader,
  SurfaceTitle,
} from "@moritzbrantner/ui/shell";
import { useEffect, useState } from "react";

import { Feed } from "../lib/playback";
import { type ReferenceRun as Run, loadReferenceRun, referenceFrames } from "../lib/reference";
import { type Frame, startCamera } from "../lib/scene";
import { CameraControls, Facts } from "./controls";
import { ClothViewport, ReloadButton } from "./viewport";

const small = (value: number) => value.toExponential(2);
const nameOf = (preset: string) => preset[0]!.toUpperCase() + preset.slice(1);

export function ReferenceRun() {
  const [run, setRun] = useState<{ data: Run; frames: Frame[] } | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [camera, setCamera] = useState(startCamera);
  const [failed, setFailed] = useState(false);
  const [feed] = useState(() => new Feed<Frame>());
  const count = run?.frames.length ?? 0;

  useEffect(() => {
    loadReferenceRun().then(
      (data) => setRun({ data, frames: referenceFrames(data) }),
      () => setFailed(true),
    );
  }, []);

  useEffect(() => {
    const frame = run?.frames[index];
    if (frame) feed.set(frame);
  }, [run, index, feed]);

  useEffect(() => {
    if (!playing || !count) return;
    const timer = setInterval(() => setIndex((current) => (current + 1) % count), 1000 / 30);
    return () => clearInterval(timer);
  }, [playing, count]);

  const shown = run?.data.frames[index];
  const go = (next: number) => {
    setPlaying(false);
    setIndex(next);
  };

  return (
    <PageContent className="grid-cols-1">
      <PageHeader>
        <div className="grid gap-1">
          <PageTitle>One recorded run</PageTitle>
          <PageDescription>
            A cotton-like sheet falls on a capsule. The build records it with the native solver.
          </PageDescription>
        </div>
      </PageHeader>
      <Surface aria-label="Recorded run">
        <SurfaceContent className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="grid min-w-0 content-start gap-4">
            <ClothViewport
              label="Recorded cloth"
              frames={feed}
              camera={camera}
              onCamera={setCamera}
              debug="surface"
              message={
                failed ? (
                  <>
                    <p>The recorded run did not load. Check your connection.</p>
                    <ReloadButton />
                  </>
                ) : run ? null : (
                  <p>Loading the recorded run</p>
                )
              }
            />
            <div className="flex items-center gap-4">
              <Button disabled={!run} onClick={() => setPlaying(!playing)}>
                {playing ? "Pause" : "Play"}
              </Button>
              <Slider
                thumbAriaLabel="Frame"
                value={[index]}
                min={0}
                max={Math.max(1, count - 1)}
                step={1}
                disabled={!run}
                onValueChange={([next]) => go(next!)}
              />
              <Button
                variant="outline"
                disabled={!run}
                onClick={() => go(count ? (index + 1) % count : 0)}
              >
                Next frame
              </Button>
            </div>
          </div>
          <aside aria-label="Frame details" className="grid min-w-0 content-start gap-4">
            {shown ? (
              <div className="[&_dl]:grid-cols-1 sm:[&_dl]:grid-cols-1 xl:[&_dl]:grid-cols-1">
                <Facts
                  label="Recorded state"
                  facts={[
                    ["Step", shown.step],
                    ["State", shown.fingerprint],
                    ["Largest stretch error", small(shown.maxStretchError)],
                    ["Largest shear error", small(shown.maxShearError)],
                    ["Largest bending error", small(shown.maxBendingError)],
                    ["Contacts solved", shown.collisionProjections],
                    ["Friction corrections", shown.frictionCorrections],
                  ]}
                />
              </div>
            ) : null}
            <CameraControls camera={camera} onChange={setCamera} />
          </aside>
        </SurfaceContent>
      </Surface>
      {run ? (
        <Surface aria-labelledby="fabrics-title" className="grid gap-4">
          <SurfaceHeader>
            <SurfaceTitle id="fabrics-title">Four fabrics, same test</SurfaceTitle>
            <SurfaceDescription>
              Each fabric is a set of solver settings. None is fitted to a measured textile.
            </SurfaceDescription>
          </SurfaceHeader>
          <SurfaceContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fabric</TableHead>
                  <TableHead className="text-right">Stretch compliance</TableHead>
                  <TableHead className="text-right">Bending compliance</TableHead>
                  <TableHead className="text-right">Friction</TableHead>
                  <TableHead className="text-right">Largest stretch error</TableHead>
                  <TableHead className="text-right">Lower edge height</TableHead>
                  <TableHead>State</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {run.data.presetSummaries.map((preset) => (
                  <TableRow key={preset.name} className="tabular-nums">
                    <TableCell>{nameOf(preset.name)}</TableCell>
                    <TableCell className="text-right">{small(preset.stretchCompliance)}</TableCell>
                    <TableCell className="text-right">{small(preset.bendingCompliance)}</TableCell>
                    <TableCell className="text-right">{preset.frictionCoefficient}</TableCell>
                    <TableCell className="text-right">{small(preset.maxStretchError)}</TableCell>
                    <TableCell className="text-right">
                      {preset.bottomMiddleY.toFixed(3)} m
                    </TableCell>
                    <TableCell className="font-mono text-xs">{preset.fingerprint}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </SurfaceContent>
        </Surface>
      ) : null}
    </PageContent>
  );
}
