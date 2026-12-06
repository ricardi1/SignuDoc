"use client";

import { Check, ChevronsUpDown, Plus } from "lucide-react";
import Link from "next/link";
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
  defaultBrandColor?: string | null;
  isAdmin?: boolean;
  workspaces: WorkspaceSummary[];
};

function WorkspaceBadgeMark({
  defaultBrandColor,
  workspace,
}: {
  defaultBrandColor?: string | null;
  workspace: WorkspaceSummary;
}) {
  if (workspace.logoUrl) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        alt=""
        className="size-4 shrink-0 rounded-full border border-(--border) bg-white object-contain p-0.5"
        src={workspace.logoUrl}
      />
    );
  }

  const color = workspace.brandColor || defaultBrandColor || "#4f46e5";

  return (
    <span
      aria-hidden="true"
      className="size-2.5 shrink-0 rounded-full ring-2 ring-black/5"
      style={{ backgroundColor: color }}
    />
  );
}

export function WorkspaceSwitcher({
  activeWorkspace,
  defaultBrandColor,
  isAdmin = false,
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

  const groupedByCompany = workspaces.reduce<
    Array<{ companyName: string; items: WorkspaceSummary[] }>
  >((acc, ws) => {
    const companyName = ws.companyName?.trim() || "Empresa Principal";
    let group = acc.find((g) => g.companyName === companyName);
    if (!group) {
      group = { companyName, items: [] };
      acc.push(group);
    }
    group.items.push(ws);
    return acc;
  }, []);

  const activeLabel = activeWorkspace.companyName
    ? `${activeWorkspace.companyName} · ${activeWorkspace.name}`
    : activeWorkspace.name;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label={`Empresa e departamento ativos: ${activeLabel}`}
          className="inline-flex max-w-[280px] items-center gap-2 rounded-full border border-(--border) bg-(--surface) px-3 py-1.5 text-xs font-bold text-(--fg) shadow-xs transition hover:border-(--border-strong) hover:bg-(--surface-subtle) disabled:opacity-60"
          disabled={isSwitching}
          type="button"
        >
          <WorkspaceBadgeMark
            defaultBrandColor={defaultBrandColor}
            workspace={activeWorkspace}
          />
          <span className="truncate">{activeLabel}</span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-(--tertiary)" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-(--tertiary)">
          Empresa → Departamento
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {groupedByCompany.map((group, groupIdx) => (
          <div key={group.companyName}>
            {groupIdx > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuLabel className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-(--tertiary)">
              {group.companyName}
            </DropdownMenuLabel>
            {group.items.map((workspace) => {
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
                  <div className="flex min-w-0 items-center gap-2.5">
                    <WorkspaceBadgeMark
                      defaultBrandColor={defaultBrandColor}
                      workspace={workspace}
                    />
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
                  </div>
                  {isActive ? (
                    <Check className="size-4 shrink-0 text-(--accent)" />
                  ) : null}
                </DropdownMenuItem>
              );
            })}
          </div>
        ))}
        {isAdmin ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild className="px-3 py-2">
              <Link
                className="flex items-center gap-2 font-semibold text-(--accent-ink)"
                href="/settings?section=empresas"
              >
                <Plus aria-hidden="true" className="size-4 shrink-0" />
                <span>Nova empresa / Gerenciar empresas</span>
              </Link>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
