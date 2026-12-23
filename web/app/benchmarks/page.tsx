import type { Metadata } from "next";

import { Benchmarks } from "../../components/benchmarks";

export const metadata: Metadata = {
  title: "Benchmarks",
  description: "How much work the cloth solver does, counted exactly.",
};

export default function Page() {
  return <Benchmarks />;
}
