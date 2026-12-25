"use client";

import { Button } from "@moritzbrantner/ui/components/stable/button";
import {
  DescriptionList,
  DescriptionListDetail,
  DescriptionListItem,
  DescriptionListTerm,
} from "@moritzbrantner/ui/components/stable/description-list";
import { Label } from "@moritzbrantner/ui/components/stable/label";
import { NativeSelect } from "@moritzbrantner/ui/components/stable/native-select";
import { NumericInput } from "@moritzbrantner/ui/components/stable/numeric-input";
import { Slider } from "@moritzbrantner/ui/components/stable/slider";
import { type ReactNode, useId } from "react";

import { type Camera, startCamera } from "../lib/scene";

/** An exact number with a slider for coarse changes. */
export function Amount(props: {
  label: string;
  unit?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Decimals shown while the field is not being edited. */
  digits?: number;
  whole?: boolean;
  disabled?: boolean;
  /** What a change does. The range is added to it. */
  help?: string;
  onChange(value: number): void;
}) {
  const { label, help, unit, value, min, max, step, digits, whole, disabled } = props;
  const id = useId();
  const change = (next: number) => props.onChange(whole ? Math.round(next) : next);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-x-3">
      <Label htmlFor={id}>{label}</Label>
      <NumericInput
        id={id}
        aria-describedby={help ? `${id}-help` : undefined}
        value={value}
        unit={unit}
        min={min}
        max={max}
        step={step}
        displayPrecision={digits}
        disabled={disabled}
        inputClassName="text-right"
        onValueChange={change}
      />
      <Slider
        className="col-span-2 mt-3 mb-1"
        thumbAriaLabel={`${label} slider`}
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onValueChange={([next]) => change(next!)}
      />
      {help ? (
        <p id={`${id}-help`} className="col-span-2 mt-1 text-sm text-muted-foreground">
          {`${min} to ${max}${unit ? ` ${unit}` : ""}. ${help}`}
        </p>
      ) : null}
    </div>
  );
}

export function Pick(props: {
  label: string;
  value: string;
  options: readonly { key: string; label: string; disabled?: boolean }[];
  disabled?: boolean;
  onChange(key: string): void;
}) {
  const id = useId();
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{props.label}</Label>
      <NativeSelect
        id={id}
        className="w-full"
        value={props.value}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.target.value)}
      >
        {props.options.map((option) => (
          <option key={option.key} value={option.key} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

export function Group(props: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={props.open} className="border-t border-border pt-1">
      <summary className="min-h-10 cursor-pointer py-2.5 text-sm font-medium">
        {props.title}
      </summary>
      <div className="grid gap-4 pt-3 pb-1">{props.children}</div>
    </details>
  );
}

const cameraFields = [
  { key: "yaw", label: "Yaw", unit: "°", min: -180, max: 180, step: 1, digits: 0 },
  { key: "pitch", label: "Pitch", unit: "°", min: -80, max: 80, step: 1, digits: 0 },
  { key: "zoom", label: "Zoom", unit: "×", min: 0.5, max: 3, step: 0.05, digits: 2 },
  { key: "panX", label: "Pan X", unit: "", min: -0.5, max: 0.5, step: 0.01, digits: 2 },
  { key: "panY", label: "Pan Y", unit: "", min: -0.5, max: 0.5, step: 0.01, digits: 2 },
] as const;

export function CameraControls(props: { camera: Camera; onChange(camera: Camera): void }) {
  const { camera, onChange } = props;
  return (
    <Group title="Camera">
      <p className="text-sm text-muted-foreground">Dragging in the view turns it too.</p>
      {cameraFields.map(({ key, ...field }) => (
        <Amount
          key={key}
          {...field}
          value={camera[key]}
          onChange={(value) => onChange({ ...camera, [key]: value })}
        />
      ))}
      <Button variant="outline" onClick={() => onChange(startCamera)}>
        Reset camera
      </Button>
    </Group>
  );
}

export function Facts(props: { label: string; facts: readonly [string, ReactNode][] }) {
  return (
    <DescriptionList
      aria-label={props.label}
      className="grid gap-x-8 gap-y-0 sm:grid-cols-2 xl:grid-cols-3"
    >
      {props.facts.map(([term, detail]) => (
        <DescriptionListItem key={term} className="flex justify-between gap-4 py-1.5 last:pb-1.5">
          <DescriptionListTerm className="font-normal">{term}</DescriptionListTerm>
          <DescriptionListDetail className="text-right font-mono text-xs leading-5 tabular-nums">
            {detail}
          </DescriptionListDetail>
        </DescriptionListItem>
      ))}
    </DescriptionList>
  );
}
