import type { Metadata } from "next";

import { ClothLab } from "../components/cloth-lab";

export const metadata: Metadata = {
  title: "Garments",
  description: "Drape, pull and pin garments simulated by a deterministic Rust solver.",
};

export default function Page() {
  return <ClothLab />;
}
