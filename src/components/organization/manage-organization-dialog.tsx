"use client";

import { FolderIcon, PencilIcon, PlusIcon, TagIcon, Trash2Icon } from "lucide-react";
import { useState, type FormEvent } from "react";

import { ShellButton } from "@/components/shared/form-shell";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { FolderRecord, TagRecord } from "@/lib/folders-tags";

const ORGANIZATION_COLOR_PRESETS = [
  "#4f46e5",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#ec4899",
  "#64748b",
] as const;

type ManageOrganizationDialogProps = {
  folders: readonly FolderRecord[];
  onFoldersChange: (folders: FolderRecord[]) => void;
  onOpenChange: (open: boolean) => void;
  onTagsChange: (tags: TagRecord[]) => void;
  open: boolean;
  tags: readonly TagRecord[];
};

export function ManageOrganizationDialog({
  folders,
  onFoldersChange,
  onOpenChange,
  onTagsChange,
  open,
  tags,
}: ManageOrganizationDialogProps) {
  const [activeTab, setActiveTab] = useState<"folders" | "tags">("folders");
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState<string>(ORGANIZATION_COLOR_PRESETS[0]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [editingColor, setEditingColor] = useState<string>(
    ORGANIZATION_COLOR_PRESETS[0],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isFolders = activeTab === "folders";
  const items = isFolders ? folders : tags;
  const endpoint = isFolders ? "/api/folders" : "/api/tags";

  function switchTab(tab: "folders" | "tags") {
    setActiveTab(tab);
    setEditingId(null);
    setError(null);
    setNewName("");
    setNewColor(
      tab === "folders"
        ? ORGANIZATION_COLOR_PRESETS[0]
        : ORGANIZATION_COLOR_PRESETS[1],
    );
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || busy) return;

    setBusy(true);
    setError(null);

    try {
      const response = await fetch(endpoint, {
        body: JSON.stringify({ color: newColor, name: trimmed }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        folder?: FolderRecord;
        tag?: TagRecord;
      } | null;

      if (!response.ok) {
        setError(payload?.error ?? "Não foi possível criar o item.");
        return;
      }

      if (isFolders && payload?.folder) {
        onFoldersChange(
          [...folders, payload.folder].sort((a, b) =>
            a.name.localeCompare(b.name, "pt-BR"),
          ),
        );
      } else if (!isFolders && payload?.tag) {
        onTagsChange(
          [...tags, payload.tag].sort((a, b) =>
            a.name.localeCompare(b.name, "pt-BR"),
          ),
        );
      }

      setNewName("");
    } catch {
      setError("Não foi possível criar o item.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(id: string) {
    const trimmed = editingName.trim();
    if (!trimmed || busy) return;

    setBusy(true);
    setError(null);

    try {
      const response = await fetch(`${endpoint}/${encodeURIComponent(id)}`, {
        body: JSON.stringify({ color: editingColor, name: trimmed }),
        headers: { "content-type": "application/json" },
        method: "PATCH",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        folder?: FolderRecord;
        tag?: TagRecord;
      } | null;

      if (!response.ok) {
        setError(payload?.error ?? "Não foi possível atualizar.");
        return;
      }

      if (isFolders && payload?.folder) {
        onFoldersChange(
          folders
            .map((item) => (item.id === id ? payload.folder! : item))
            .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
        );
      } else if (!isFolders && payload?.tag) {
        onTagsChange(
          tags
            .map((item) => (item.id === id ? payload.tag! : item))
            .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
        );
      }

      setEditingId(null);
    } catch {
      setError("Não foi possível atualizar.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    if (busy) return;

    setBusy(true);
    setError(null);

    try {
      const response = await fetch(`${endpoint}/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setError(payload?.error ?? "Não foi possível excluir.");
        return;
      }

      if (isFolders) {
        onFoldersChange(folders.filter((item) => item.id !== id));
      } else {
        onTagsChange(tags.filter((item) => item.id !== id));
      }

      if (editingId === id) {
        setEditingId(null);
      }
    } catch {
      setError("Não foi possível excluir.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Pastas e etiquetas</DialogTitle>
          <DialogDescription>
            Crie, renomeie ou exclua pastas e etiquetas para organizar seus
            envelopes. Excluir uma pasta ou etiqueta não exclui os envelopes.
          </DialogDescription>
        </DialogHeader>

        <div className="segmented self-start" role="tablist">
          <button
            aria-selected={isFolders}
            className="segmented-item inline-flex items-center gap-1.5"
            data-active={isFolders}
            onClick={() => switchTab("folders")}
            role="tab"
            type="button"
          >
            <FolderIcon aria-hidden="true" className="size-3.5" />
            Pastas ({folders.length})
          </button>
          <button
            aria-selected={!isFolders}
            className="segmented-item inline-flex items-center gap-1.5"
            data-active={!isFolders}
            onClick={() => switchTab("tags")}
            role="tab"
            type="button"
          >
            <TagIcon aria-hidden="true" className="size-3.5" />
            Etiquetas ({tags.length})
          </button>
        </div>

        {error ? (
          <div className="notice notice-danger text-sm" role="alert">
            {error}
          </div>
        ) : null}

        <form className="space-y-3" onSubmit={handleCreate}>
          <div className="flex gap-2">
            <input
              aria-label={
                isFolders ? "Nome da nova pasta" : "Nome da nova etiqueta"
              }
              className="field-input flex-1"
              disabled={busy}
              maxLength={60}
              onChange={(event) => setNewName(event.target.value)}
              placeholder={
                isFolders
                  ? "Nova pasta (ex.: Contratos RH)"
                  : "Nova etiqueta (ex.: Urgente)"
              }
              type="text"
              value={newName}
            />
            <ShellButton
              disabled={busy || newName.trim().length === 0}
              type="submit"
            >
              <PlusIcon aria-hidden="true" className="size-4" />
              Criar
            </ShellButton>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-(--secondary)">
              Cor:
            </span>
            {ORGANIZATION_COLOR_PRESETS.map((color) => (
              <button
                aria-label={`Selecionar cor ${color}`}
                aria-pressed={newColor === color}
                className={`size-6 rounded-full border-2 transition ${
                  newColor === color
                    ? "scale-110 border-(--fg)"
                    : "border-transparent"
                }`}
                key={color}
                onClick={() => setNewColor(color)}
                style={{ backgroundColor: color }}
                type="button"
              />
            ))}
          </div>
        </form>

        <div className="max-h-64 space-y-2 overflow-y-auto pt-1">
          {items.length === 0 ? (
            <p className="rounded-xl bg-(--surface) px-4 py-6 text-center text-sm text-(--secondary)">
              {isFolders
                ? "Nenhuma pasta criada ainda."
                : "Nenhuma etiqueta criada ainda."}
            </p>
          ) : (
            items.map((item) => {
              const isEditing = editingId === item.id;

              return (
                <div
                  className="well flex flex-col gap-2 px-3.5 py-2.5"
                  key={item.id}
                >
                  {isEditing ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <input
                          aria-label="Novo nome"
                          className="field-input min-h-9 flex-1 py-1"
                          disabled={busy}
                          maxLength={60}
                          onChange={(event) =>
                            setEditingName(event.target.value)
                          }
                          type="text"
                          value={editingName}
                        />
                        <button
                          className="btn-quiet"
                          disabled={busy || editingName.trim().length === 0}
                          onClick={() => handleSaveEdit(item.id)}
                          type="button"
                        >
                          Salvar
                        </button>
                        <button
                          className="btn-quiet"
                          disabled={busy}
                          onClick={() => setEditingId(null)}
                          type="button"
                        >
                          Cancelar
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {ORGANIZATION_COLOR_PRESETS.map((color) => (
                          <button
                            aria-label={`Cor ${color}`}
                            className={`size-5 rounded-full border-2 ${
                              editingColor === color
                                ? "border-(--fg)"
                                : "border-transparent"
                            }`}
                            key={color}
                            onClick={() => setEditingColor(color)}
                            style={{ backgroundColor: color }}
                            type="button"
                          />
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="size-3 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="truncate text-sm font-semibold text-(--fg)">
                          {item.name}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          aria-label={`Renomear ${item.name}`}
                          className="btn-quiet px-2 py-1"
                          disabled={busy}
                          onClick={() => {
                            setEditingId(item.id);
                            setEditingName(item.name);
                            setEditingColor(item.color);
                          }}
                          type="button"
                        >
                          <PencilIcon aria-hidden="true" className="size-3.5" />
                        </button>
                        <button
                          aria-label={`Excluir ${item.name}`}
                          className="btn-quiet btn-quiet-danger px-2 py-1"
                          disabled={busy}
                          onClick={() => handleDelete(item.id)}
                          type="button"
                        >
                          <Trash2Icon aria-hidden="true" className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
