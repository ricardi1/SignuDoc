import { ChevronLeft, ChevronRight } from "lucide-react";

export type ShellNavItem = {
  href: string;
  label: string;
};

export const primaryNavItems: ShellNavItem[] = [
  { href: "/dashboard", label: "Documentos" },
  { href: "/templates", label: "Modelos" },
  { href: "/reports", label: "Relatórios" },
  { href: "/envelopes/new", label: "Novo envelope" },
  { href: "/settings", label: "Configurações" },
];

export const ChevronLeftIcon = ChevronLeft;

export const ChevronRightIcon = ChevronRight;
