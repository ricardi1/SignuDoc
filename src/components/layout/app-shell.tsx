"use client";

import { ChevronDown, LogOut, ShieldCheck, User } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ComponentProps, type ReactNode } from "react";

import { Brand } from "@/components/layout/brand";
import {
  primaryNavItems,
  type ShellNavItem,
} from "@/components/layout/nav-items";
import { WorkspaceSwitcher } from "@/components/layout/workspace-switcher";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth/client";
import { cn } from "@/lib/cn";
import { getInitials } from "@/lib/initials";
import type { WorkspaceSummary } from "@/lib/workspaces";

type AppShellProps = {
  activeWorkspace?: WorkspaceSummary;
  children: ReactNode;
  defaultBrandColor?: string | null;
  isAdmin?: boolean;
  /** Shown to the administrator until email can reach signers. */
  showEmailSetupNotice?: boolean;
  user: {
    email: string;
    name: string;
  };
  workspaces?: WorkspaceSummary[];
};

type ShellSection =
  | "account"
  | "documents"
  | "new-envelope"
  | "settings"
  | "templates"
  | "workspace";

export function AppShell({
  activeWorkspace,
  children,
  defaultBrandColor,
  isAdmin = false,
  showEmailSetupNotice = false,
  user,
  workspaces = [],
}: AppShellProps) {
  const pathname = usePathname() ?? "/dashboard";
  const router = useRouter();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const currentSection = resolveSection(pathname);
  const initials = getInitials(user.name, { max: 2 }) || "SU";
  const roleBadgeLabel = isAdmin
    ? "Super Admin"
    : activeWorkspace?.memberRole === "admin"
      ? "Admin do Workspace"
      : "Membro";

  async function handleSignOut() {
    if (isSigningOut) {
      return;
    }

    setIsSigningOut(true);

    const result = await authClient.signOut({
      fetchOptions: {
        onSuccess: () => {
          router.replace("/login");
        },
      },
    });

    if (result.error) {
      setIsSigningOut(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 bg-[rgba(243,244,248,0.86)] backdrop-blur-md">
        <div className="page-width flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3 sm:py-4">
          <div className="flex min-w-0 items-center gap-4 sm:gap-7">
            <Brand href="/" />
            {activeWorkspace ? (
              <WorkspaceSwitcher
                activeWorkspace={activeWorkspace}
                defaultBrandColor={defaultBrandColor}
                workspaces={workspaces}
              />
            ) : null}
            <nav
              aria-label="Área de trabalho"
              className="hidden items-center gap-1 md:flex"
            >
              {primaryNavItems.map((item) => (
                <AppNavLink
                  currentSection={currentSection}
                  item={item}
                  key={item.href}
                />
              ))}
            </nav>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                aria-label={`Menu da conta de ${user.name}`}
                className="inline-flex items-center gap-2 rounded-full border border-transparent py-1 pl-1 pr-2.5 text-left transition hover:border-(--border) hover:bg-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent)"
                type="button"
              >
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-[#ffd9c2] text-[0.8125rem] font-bold text-[#7a3412]">
                  {initials}
                </span>
                <span className="hidden max-w-[140px] truncate text-sm font-semibold text-(--fg) sm:inline">
                  {user.name}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className="hidden size-3.5 text-(--tertiary) sm:inline"
                />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel className="space-y-1.5 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-(--fg)">
                    {user.name}
                  </p>
                  <p className="mt-0.5 truncate text-xs font-normal text-(--tertiary)">
                    {user.email}
                  </p>
                </div>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-bold",
                    isAdmin
                      ? "bg-(--accent-softer) text-(--accent-ink)"
                      : "bg-(--surface-subtle) text-(--secondary)",
                  )}
                >
                  {isAdmin ? (
                    <ShieldCheck aria-hidden="true" className="size-3" />
                  ) : null}
                  {roleBadgeLabel}
                </span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link className="flex items-center gap-2" href="/account">
                  <User aria-hidden="true" className="size-4" />
                  <span>Minha Conta</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={isSigningOut}
                onSelect={(
                  event: ComponentProps<
                    typeof DropdownMenuItem
                  >["onSelect"] extends ((event: infer T) => void) | undefined
                    ? T
                    : never,
                ) => {
                  event.preventDefault();
                  void handleSignOut();
                }}
                variant="destructive"
              >
                <LogOut aria-hidden="true" className="size-4" />
                <span>{isSigningOut ? "Saindo..." : "Sair"}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <nav
            aria-label="Área de trabalho"
            className="-mx-1 flex w-full items-center gap-1 overflow-x-auto px-1 pb-1 md:hidden"
          >
            {primaryNavItems.map((item) => (
              <AppNavLink
                currentSection={currentSection}
                item={item}
                key={item.href}
              />
            ))}
          </nav>
        </div>
      </header>

      <main className="flex-1 pb-14 pt-2 sm:pt-4">
        <div className="page-width">
          {showEmailSetupNotice && currentSection !== "settings" ? (
            <div
              className="mb-5 flex flex-col gap-3 rounded-2xl bg-(--warning-soft) px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
              role="status"
            >
              <p className="text-sm leading-6 text-(--fg)">
                <span className="font-bold">O e-mail ainda não está configurado.</span>{" "}
                Enquanto isso não for feito, signatários e novos usuários não
                receberão mensagens deste site.
              </p>
              <Link
                className="shrink-0 text-sm font-bold text-(--warning) underline underline-offset-4"
                href="/settings?section=sistema"
              >
                Concluir configuração de e-mail
              </Link>
            </div>
          ) : null}
          {children}
        </div>
      </main>
    </div>
  );
}

function AppNavLink({
  currentSection,
  item,
}: {
  currentSection: ShellSection;
  item: ShellNavItem;
}) {
  const isActive = currentSection === resolveSection(item.href);

  return (
    <Link
      aria-current={isActive ? "page" : undefined}
      className={cn(
        "inline-flex min-h-9 shrink-0 items-center rounded-[0.625rem] px-3.5 text-sm transition",
        isActive
          ? "bg-white font-bold text-(--fg) shadow-(--shadow-xs)"
          : "font-semibold text-(--secondary) hover:bg-[rgba(255,255,255,0.6)] hover:text-(--fg)",
      )}
      href={item.href}
    >
      {item.label}
    </Link>
  );
}

function resolveSection(pathname: string): ShellSection {
  if (pathname === "/account" || pathname.startsWith("/account/")) {
    return "account";
  }

  if (pathname === "/settings" || pathname.startsWith("/settings/")) {
    return "settings";
  }

  if (
    pathname === "/envelopes/new" ||
    pathname.startsWith("/envelopes/new/") ||
    /^\/envelopes\/[^/]+\/(review|signers)$/.test(pathname)
  ) {
    return "new-envelope";
  }

  if (pathname === "/dashboard" || /^\/envelopes\/[^/]+$/.test(pathname)) {
    return "documents";
  }

  if (pathname === "/templates" || pathname.startsWith("/templates/")) {
    return "templates";
  }

  return "workspace";
}
