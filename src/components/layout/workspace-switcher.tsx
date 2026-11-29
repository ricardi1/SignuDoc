"use client";

import { Building2, Check, ChevronsUpDown } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { WorkspaceSummary } from "@/lib/workspaces";

type WorkspaceSwitcherProps = {
  activeWorkspace: WorkspaceSummary;
  workspaces: WorkspaceSummary[];
};

export function WorkspaceSwitcher({
  activeWorkspace,
  workspaces,
}: WorkspaceSwitcherProps) {
  const router = useRouter();
  const pathname = usePathname() ?? "/dashboard";
  const [isSwitching, setIsSwitching] = useState(false);

  async function handleSelect(workspaceId: string) {
    if (isSwitching || workspaceId === activeWorkspace.id) {
      return;
    }

    setIsSwitching(true);

    try {
      const response = await fetch("/api/workspaces/active", {
        body: JSON.stringify({ workspaceId }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });

      if (!response.ok) {
        return;
      }

      // If viewing a specific envelope that belongs to the previous workspace,
      // navigate back to dashboard so the user sees the new workspace's list.
      if (/^\/envelopes\/[^/]+/.test(pathname) && pathname !== "/envelopes/new") {
        router.push("/dashboard");
      }
      router.refresh();
    } finally {
      setIsSwitching(false);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label={`Departamento ativo: ${activeWorkspace.name}`}
          className="inline-flex max-w-[210px] items-center gap-2 rounded-full border border-(--border) bg-(--surface) px-3 py-1.5 text-xs font-bold text-(--fg) shadow-xs transition hover:border-(--border-strong) hover:bg-(--surface-subtle) disabled:opacity-60"
          disabled={isSwitching}
          type="button"
        >
          <Building2 className="size-3.5 shrink-0 text-(--accent)" />
          <span className="truncate">{activeWorkspace.name}</span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-(--tertiary)" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-(--tertiary)">
          Departamento ativo
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {workspaces.map((workspace) => {
          const isActive = workspace.id === activeWorkspace.id;

          return (
            <DropdownMenuItem
              className="flex items-center justify-between gap-2 px-3 py-2"
              disabled={isSwitching}
              key={workspace.id}
              onSelect={() => {
                void handleSelect(workspace.id);
              }}
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-(--fg)">
                  {workspace.name}
                </p>
                {workspace.description ? (
                  <p className="truncate text-xs text-(--tertiary)">
                    {workspace.description}
                  </p>
                ) : null}
              </div>
              {isActive ? (
                <Check className="size-4 shrink-0 text-(--accent)" />
              ) : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
