"use client";

import { PageShell, ShowcaseShell, labCatalog } from "@moritzbrantner/ui/shell";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const pages = [
  { label: "Garments", href: "/" },
  { label: "Reference run", href: "/reference/" },
  { label: "Costs", href: "/costs/" },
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
      ]}
    >
      <PageShell background="none" maxWidth="wide" padding="compact">
        {children}
      </PageShell>
    </ShowcaseShell>
  );
}
