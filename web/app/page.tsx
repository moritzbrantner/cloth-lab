import type { Metadata } from "next";

import { ClothLab } from "../components/cloth-lab";

export const metadata: Metadata = {
  // The layout's title template does not reach the page beside it.
  title: { absolute: "Garments · Cloth Lab" },
  description: "Drape, pull and pin garments simulated by a deterministic Rust solver.",
};

export default function Page() {
  return <ClothLab />;
}
