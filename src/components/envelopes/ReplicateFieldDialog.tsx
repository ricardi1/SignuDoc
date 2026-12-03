"use client";

import { CopyPlusIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/cn";
import { parsePageRange } from "@/lib/field-replication";

type ReplicationMode = "all" | "all_except_last" | "custom";

type ReplicateFieldDialogProps = {
  currentPage: number;
  fieldLabel: string;
  onClose: () => void;
  onConfirm: (options: {
    avoidDuplicates: boolean;
    targetPages: number[];
  }) => void;
  open: boolean;
  totalPages: number;
};

export function ReplicateFieldDialog({
  currentPage,
  fieldLabel,
  onClose,
  onConfirm,
  open,
  totalPages,
}: ReplicateFieldDialogProps) {
  const [mode, setMode] = useState<ReplicationMode>("all");
  const [customRange, setCustomRange] = useState("");
  const [avoidDuplicates, setAvoidDuplicates] = useState(true);

  const resolution = useMemo(() => {
    if (mode === "all") {
      const pages: number[] = [];
      for (let p = 1; p <= totalPages; p += 1) {
        if (p !== currentPage) {
          pages.push(p);
        }
      }
      return { error: undefined, pages };
    }

    if (mode === "all_except_last") {
      const pages: number[] = [];
      for (let p = 1; p < totalPages; p += 1) {
        if (p !== currentPage) {
          pages.push(p);
        }
      }
      return { error: undefined, pages };
    }

    const parsed = parsePageRange(customRange, totalPages);
    if (parsed.error) {
      return { error: parsed.error, pages: [] };
    }

    const filtered = parsed.pages.filter((p) => p !== currentPage);
    if (filtered.length === 0) {
      return {
        error:
          "Selecione pelo menos uma página diferente da página atual.",
        pages: [],
      };
    }

    return { error: undefined, pages: filtered };
  }, [currentPage, customRange, mode, totalPages]);

  const count = resolution.pages.length;

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onClose();
        }
      }}
      open={open}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CopyPlusIcon className="h-4 w-4 text-(--accent)" />
            Replicar para páginas
          </DialogTitle>
          <DialogDescription>
            Copie o campo <strong>{fieldLabel}</strong> (página {currentPage})
            para outras páginas do documento mantendo edição independente.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-2">
            {(
              [
                {
                  description: `Aplica em todas as páginas exceto a página ${currentPage}.`,
                  id: "all" as const,
                  title: "Todas as páginas",
                },
                {
                  description:
                    "Ideal para rubricas nas páginas iniciais (1 até a penúltima).",
                  id: "all_except_last" as const,
                  title: "Todas exceto a última",
                },
                {
                  description: "Informe páginas específicas ou intervalos.",
                  id: "custom" as const,
                  title: "Intervalo personalizado",
                },
              ] as const
            ).map((option) => (
              <button
                className={cn(
                  "flex w-full flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition",
                  mode === option.id
                    ? "border-(--accent) bg-(--accent-softer)/50 ring-1 ring-(--accent)"
                    : "border-(--border) bg-white hover:bg-(--surface-subtle)",
                )}
                key={option.id}
                onClick={() => setMode(option.id)}
                type="button"
              >
                <span className="text-sm font-bold text-(--fg)">
                  {option.title}
                </span>
                <span className="text-xs text-(--secondary)">
                  {option.description}
                </span>
              </button>
            ))}
          </div>

          {mode === "custom" ? (
            <div className="space-y-1.5">
              <label
                className="block text-xs font-semibold text-(--secondary)"
                htmlFor="replicate-page-range"
              >
                Páginas de destino (1 a {totalPages})
              </label>
              <input
                className="w-full rounded-xl border border-(--border) bg-white px-3 py-2 text-sm text-(--fg) outline-none transition focus:border-(--accent)"
                id="replicate-page-range"
                onChange={(e) => setCustomRange(e.target.value)}
                placeholder="Ex.: 1-4, 6"
                type="text"
                value={customRange}
              />
              {resolution.error ? (
                <p className="text-xs font-medium text-rose-600" role="alert">
                  {resolution.error}
                </p>
              ) : null}
            </div>
          ) : null}

          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-(--border) bg-(--surface-subtle) px-3 py-2.5 text-xs font-medium text-(--fg)">
            <Checkbox
              checked={avoidDuplicates}
              onCheckedChange={(checked) =>
                setAvoidDuplicates(checked === true)
              }
            />
            <span>Evitar duplicatas na mesma posição</span>
          </label>

          <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-(--secondary)">
            {count === 0
              ? "Nenhuma página adicional selecionada."
              : count === 1
                ? "Será replicado em 1 página adicional."
                : `Será replicado em ${count} páginas adicionais.`}
          </p>
        </div>

        <DialogFooter className="gap-2">
          <Button onClick={onClose} type="button" variant="outline">
            Cancelar
          </Button>
          <Button
            disabled={count === 0 || Boolean(resolution.error)}
            onClick={() => {
              onConfirm({
                avoidDuplicates,
                targetPages: resolution.pages,
              });
              onClose();
            }}
            type="button"
            variant="default"
          >
            Replicar ({count})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
