import type { Metadata } from "next";

import { Costs } from "../../components/costs";

export const metadata: Metadata = {
  title: "Costs",
  description: "How much work the cloth solver does, counted exactly.",
};

export default function Page() {
  return <Costs />;
}
