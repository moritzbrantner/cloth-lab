"use client";

import { PageShell, ShowcaseShell, labCatalog } from "@moritzbrantner/ui/shell";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const pages = [
  { label: "Garments", href: "/" },
  { label: "Reference run", href: "/reference/" },
  { label: "Benchmarks", href: "/benchmarks/" },
];

export function SiteFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <ShowcaseShell
      projects={labCatalog}
      currentId="cloth-lab"
      homeHref="/"
      linkComponent={Link}
      familyLabel="Labs"
      nav={pages.map((page) => ({ ...page, active: pathname === page.href }))}
      builtWith={[
        {
          label: "three-d-renderer",
          href: "https://github.com/moritzbrantner/3d-lab",
          description: "Draws the cloth, the mannequin and the obstacle.",
        },
        {
          label: "three-d-animation",
          href: "https://github.com/moritzbrantner/3d-lab",
          description: "Moves the mannequin's joints inside the Rust solver.",
        },
        {
          label: "rust-kernels",
          href: "https://github.com/moritzbrantner/rust-kernels",
          description: "Finds nearby cloth for self collision.",
        },
        {
          label: "ui",
          href: "https://github.com/moritzbrantner/ui",
          description: "Components, theme and this page frame.",
        },
        {
          label: "charts",
          href: "https://github.com/moritzbrantner/charts",
          description: "The charts of the benchmarks.",
        },
        {
          label: "tables",
          href: "https://github.com/moritzbrantner/tables",
          description: "The table of all counts.",
        },
      ]}
    >
      <PageShell background="none" maxWidth="wide" padding="compact">
        {children}
      </PageShell>
    </ShowcaseShell>
  );
}
