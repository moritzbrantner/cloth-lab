import type { Metadata } from "next";

import { ReferenceRun } from "../../components/reference-run";

export const metadata: Metadata = {
  title: "Reference run",
  description: "A recorded solver run with its errors, contacts and state fingerprints.",
};

export default function Page() {
  return <ReferenceRun />;
}
