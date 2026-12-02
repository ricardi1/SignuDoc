"use client";

import { Loader2 } from "lucide-react";
import { useEffect } from "react";

import { ShellButton } from "@/components/shared/form-shell";
import { cn } from "@/lib/cn";

type StickySaveBarProps = {
  discardLabel?: string;
  isDirty: boolean;
  isSaving: boolean;
  message?: string;
  onDiscard: () => void;
  onSave: () => void;
  saveLabel?: string;
};

export function StickySaveBar({
  discardLabel = "Descartar",
  isDirty,
  isSaving,
  message = "Você tem alterações não salvas",
  onDiscard,
  onSave,
  saveLabel = "Salvar alterações",
}: StickySaveBarProps) {
  useEffect(() => {
    if (!isDirty) {
      return;
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  return (
    <div
      aria-hidden={!isDirty}
      aria-live="polite"
      className={cn(
        "fixed bottom-4 left-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 transition-all duration-200 ease-out",
        isDirty
          ? "pointer-events-auto translate-y-0 opacity-100"
          : "pointer-events-none translate-y-4 opacity-0",
      )}
      role="region"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-(--border) bg-(--paper)/95 px-4 py-3 shadow-xl backdrop-blur-md sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="size-2.5 shrink-0 rounded-full bg-amber-500 ring-4 ring-amber-500/20"
          />
          <p className="truncate text-sm font-semibold text-(--fg)">
            {message}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <ShellButton
            className="h-9 px-3.5 text-xs"
            disabled={!isDirty || isSaving}
            onClick={onDiscard}
            type="button"
            variant="secondary"
          >
            {discardLabel}
          </ShellButton>
          <ShellButton
            className="h-9 px-4 text-xs"
            disabled={!isDirty || isSaving}
            onClick={onSave}
            type="button"
            variant="primary"
          >
            {isSaving ? (
              <>
                <Loader2
                  aria-hidden="true"
                  className="size-3.5 animate-spin"
                />
                Salvando...
              </>
            ) : (
              saveLabel
            )}
          </ShellButton>
        </div>
      </div>
    </div>
  );
}
