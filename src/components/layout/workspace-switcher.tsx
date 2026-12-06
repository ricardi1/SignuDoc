"use client";

import { Building2, Check, ChevronsUpDown, Plus } from "lucide-react";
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
  canManageCompanies?: boolean;
  defaultBrandColor?: string | null;
  isAdmin?: boolean;
  workspaces: WorkspaceSummary[];
};

function ContextBadgeMark({
  defaultBrandColor,
  workspace,
}: {
  defaultBrandColor?: string | null;
  workspace: WorkspaceSummary;
}) {
  const logo = workspace.logoUrl || workspace.companyLogoUrl;
  if (logo) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        alt=""
        className="size-4 shrink-0 rounded-full border border-(--border) bg-white object-contain p-0.5"
        src={logo}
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
  canManageCompanies = false,
  defaultBrandColor,
  isAdmin = false,
  workspaces,
}: WorkspaceSwitcherProps) {
  const router = useRouter();
  const pathname = usePathname() ?? "/dashboard";
  const [isSwitching, setIsSwitching] = useState(false);

  const companyDisplayName =
    activeWorkspace.companyName?.trim() || "Empresa Principal";
  const activeLabel = `${companyDisplayName} › ${activeWorkspace.name}`;

  async function applyContextSelection(payload: {
    companyId?: string;
    workspaceId?: string;
  }) {
    if (isSwitching) {
      return;
    }

    setIsSwitching(true);
    try {
      const response = await fetch("/api/workspaces/active", {
        body: JSON.stringify(payload),
        headers: { "content-type": "application/json" },
        method: "POST",
      });

      if (!response.ok) {
        return;
      }

      const data = (await response.json()) as {
        activeWorkspace?: { id?: string };
      };

      // Notify client components (e.g. BatchesArchiveBar) to immediately reload
      window.dispatchEvent(
        new CustomEvent("signudoc:context-changed", {
          detail: { workspaceId: data.activeWorkspace?.id ?? payload.workspaceId },
        }),
      );

      // Navigate cleanly if viewing an envelope from the previous department
      if (
        /^\/envelopes\/[^/]+/.test(pathname) &&
        pathname !== "/envelopes/new"
      ) {
        router.push("/dashboard");
      } else if (pathname === "/dashboard") {
        // Clear stale batch/metadata filters from the previous department
        router.push("/dashboard");
      }
      router.refresh();
    } finally {
      setIsSwitching(false);
    }
  }

  // Se o usuário só tem acesso a 1 empresa e 1 departamento, exibe de forma limpa e estática
  if (workspaces.length <= 1) {
    return (
      <div
        aria-label={`Contexto ativo: ${activeLabel}`}
        className="inline-flex max-w-[300px] items-center gap-2 rounded-full border border-(--border) bg-(--surface) px-3 py-1.5 text-xs font-bold text-(--fg) shadow-xs"
      >
        <ContextBadgeMark
          defaultBrandColor={defaultBrandColor}
          workspace={activeWorkspace}
        />
        <span className="truncate">{activeLabel}</span>
      </div>
    );
  }

  const groupedByCompany = workspaces.reduce<
    Array<{
      companyId: string | null;
      companyName: string;
      items: WorkspaceSummary[];
    }>
  >((acc, ws) => {
    const cName = ws.companyName?.trim() || "Empresa Principal";
    const cId = ws.companyId ?? null;
    let group = acc.find(
      (g) => (cId && g.companyId === cId) || g.companyName === cName,
    );
    if (!group) {
      group = { companyId: cId, companyName: cName, items: [] };
      acc.push(group);
    }
    group.items.push(ws);
    return acc;
  }, []);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label={`Contexto ativo: ${activeLabel}`}
          className="inline-flex max-w-[300px] items-center gap-2 rounded-full border border-(--border) bg-(--surface) px-3 py-1.5 text-xs font-bold text-(--fg) shadow-xs transition hover:border-(--border-strong) hover:bg-(--surface-subtle) disabled:opacity-60"
          disabled={isSwitching}
          type="button"
        >
          <ContextBadgeMark
            defaultBrandColor={defaultBrandColor}
            workspace={activeWorkspace}
          />
          <span className="truncate">
            {isSwitching ? "Alternando..." : activeLabel}
          </span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-(--tertiary)" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-(--tertiary)">
          Empresa › Departamento
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {groupedByCompany.map((group, groupIdx) => {
          const isCurrentCompany = group.items.some(
            (w) => w.id === activeWorkspace.id,
          );
          return (
            <div key={group.companyId ?? group.companyName}>
              {groupIdx > 0 ? <DropdownMenuSeparator /> : null}
              <button
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] font-bold uppercase tracking-wide text-(--tertiary) hover:bg-(--surface-subtle) hover:text-(--fg)"
                disabled={isSwitching}
                onClick={() => {
                  if (!isCurrentCompany && group.companyId) {
                    void applyContextSelection({ companyId: group.companyId });
                  } else if (group.items[0] && !isCurrentCompany) {
                    void applyContextSelection({
                      workspaceId: group.items[0].id,
                    });
                  }
                }}
                type="button"
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Building2 className="size-3 shrink-0" />
                  <span className="truncate">{group.companyName}</span>
                </span>
              </button>
              {group.items.map((workspace) => {
                const isActive = workspace.id === activeWorkspace.id;

                return (
                  <DropdownMenuItem
                    className="flex items-center justify-between gap-2 pl-6 pr-3 py-2"
                    disabled={isSwitching}
                    key={workspace.id}
                    onSelect={() => {
                      if (workspace.id !== activeWorkspace.id) {
                        void applyContextSelection({
                          workspaceId: workspace.id,
                        });
                      }
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <ContextBadgeMark
                        defaultBrandColor={defaultBrandColor}
                        workspace={workspace}
                      />
                      <span className="truncate text-sm font-semibold text-(--fg)">
                        {workspace.name}
                      </span>
                    </div>
                    {isActive ? (
                      <Check className="size-4 shrink-0 text-(--accent)" />
                    ) : null}
                  </DropdownMenuItem>
                );
              })}
            </div>
          );
        })}
        {isAdmin || canManageCompanies ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild className="px-3 py-2">
              <Link
                className="flex items-center gap-2 font-semibold text-(--accent-ink)"
                href="/settings?section=empresas"
              >
                <Plus aria-hidden="true" className="size-4 shrink-0" />
                <span>Gerenciar empresas e departamentos</span>
              </Link>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
