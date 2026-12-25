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
const millimetres = (metres: number) => `${(metres * 1000).toFixed(1)} mm`;
const centimetres = (metres: number) => `${(metres * 100).toFixed(1)} cm`;
const nameOf = (preset: string) => preset[0]!.toUpperCase() + preset.slice(1);

function fabricConclusion(presets: Run["presetSummaries"]) {
  const byDrop = presets.toSorted((a, b) => b.bottomMiddleY - a.bottomMiddleY);
  const [least, most] = [byDrop[0]!, byDrop.at(-1)!];
  return `${nameOf(least.name)} cloth sags least and ${most.name} cloth most: the middle of the lower edge drops ${centimetres(-least.bottomMiddleY)} and ${centimetres(-most.bottomMiddleY)}.`;
}

export function ReferenceRun() {
  const [run, setRun] = useState<{ data: Run; frames: Frame[] } | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [camera, setCamera] = useState(startCamera);
  const [failed, setFailed] = useState(false);
  const [feed] = useState(() => new Feed<Frame>());
  const count = run?.frames.length ?? 0;

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPlaying(false);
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
            A cotton-like sheet, held at two corners, falls on a capsule. The native solver records
            it for every build, so a change in its results shows here.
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
                    ["Largest stretch error", millimetres(shown.maxStretchError)],
                    ["Largest shear error", millimetres(shown.maxShearError)],
                    ["Largest bending error", small(shown.maxBendingError)],
                    ["Contacts solved", shown.collisionProjections],
                    ["Friction corrections", shown.frictionCorrections],
                  ]}
                />
              </div>
            ) : null}
            <p className="text-sm text-muted-foreground">
              State is a checksum of every point. Two runs with the same state are identical.
            </p>
            <CameraControls camera={camera} onChange={setCamera} />
          </aside>
        </SurfaceContent>
      </Surface>
      {run ? (
        <Surface aria-labelledby="fabrics-title" className="grid gap-4">
          <SurfaceHeader>
            <SurfaceTitle id="fabrics-title">Four fabrics, same test</SurfaceTitle>
            <SurfaceDescription>{fabricConclusion(run.data.presetSummaries)}</SurfaceDescription>
          </SurfaceHeader>
          <SurfaceContent className="grid grid-cols-1 gap-3">
            <p className="text-sm text-muted-foreground sm:hidden">
              Scroll the table sideways for the solver settings.
            </p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fabric</TableHead>
                  <TableHead className="text-right">Drop</TableHead>
                  <TableHead className="text-right">Largest stretch</TableHead>
                  <TableHead className="text-right">Friction</TableHead>
                  <TableHead className="text-right">Stretch compliance</TableHead>
                  <TableHead className="text-right">Bending compliance</TableHead>
                  <TableHead>State</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {run.data.presetSummaries.map((preset) => (
                  <TableRow key={preset.name} className="tabular-nums">
                    <TableCell>{nameOf(preset.name)}</TableCell>
                    <TableCell className="text-right">
                      {centimetres(-preset.bottomMiddleY)}
                    </TableCell>
                    <TableCell className="text-right">
                      {millimetres(preset.maxStretchError)}
                    </TableCell>
                    <TableCell className="text-right">{preset.frictionCoefficient}</TableCell>
                    <TableCell className="text-right">{small(preset.stretchCompliance)}</TableCell>
                    <TableCell className="text-right">{small(preset.bendingCompliance)}</TableCell>
                    <TableCell className="font-mono text-xs">{preset.fingerprint}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="text-sm text-muted-foreground">
              Measured on a sheet of 6 by 6 points after 240 steps. Compliance is how easily the
              solver lets the cloth give, in metres per newton for stretching. The fabrics are sets
              of such settings; none is fitted to a real textile.
            </p>
          </SurfaceContent>
        </Surface>
      ) : null}
    </PageContent>
  );
}
