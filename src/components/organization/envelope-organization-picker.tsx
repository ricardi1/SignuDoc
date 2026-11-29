"use client";

import { CheckIcon, FolderIcon, TagIcon } from "lucide-react";
import { useEffect, useState } from "react";

import type { FolderRecord, TagRecord } from "@/lib/folders-tags";

export function EnvelopeOrganizationBadges({
  folder,
  tags = [],
}: {
  folder?: FolderRecord | null;
  tags?: readonly TagRecord[];
}) {
  if (!folder && tags.length === 0) {
    return null;
  }

  return (
    <span className="flex flex-wrap items-center gap-1.5 px-1">
      {folder ? (
        <span
          className="inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[0.7rem] font-semibold"
          style={{
            backgroundColor: `${folder.color}1a`,
            color: folder.color,
          }}
        >
          <FolderIcon aria-hidden="true" className="size-3 shrink-0" />
          <span className="truncate">{folder.name}</span>
        </span>
      ) : null}
      {tags.map((tag) => (
        <span
          className="inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[0.7rem] font-semibold"
          key={tag.id}
          style={{
            backgroundColor: `${tag.color}1a`,
            color: tag.color,
          }}
        >
          <span
            aria-hidden="true"
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: tag.color }}
          />
          <span className="truncate">{tag.name}</span>
        </span>
      ))}
    </span>
  );
}

type EnvelopeOrganizationPickerProps = {
  disabled?: boolean;
  envelopeId: string;
  initialFolder?: FolderRecord | null;
  initialTags?: readonly TagRecord[];
};

export function EnvelopeOrganizationPicker({
  disabled = false,
  envelopeId,
  initialFolder = null,
  initialTags = [],
}: EnvelopeOrganizationPickerProps) {
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [tags, setTags] = useState<TagRecord[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string>(
    initialFolder?.id ?? "",
  );
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>(() =>
    initialTags.map((tag) => tag.id),
  );
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadOptions() {
      try {
        const [foldersRes, tagsRes] = await Promise.all([
          fetch("/api/folders"),
          fetch("/api/tags"),
        ]);

        if (!active) return;

        if (foldersRes.ok) {
          const data = (await foldersRes.json().catch(() => null)) as {
            folders?: FolderRecord[];
          } | null;
          setFolders(data?.folders ?? []);
        }

        if (tagsRes.ok) {
          const data = (await tagsRes.json().catch(() => null)) as {
            tags?: TagRecord[];
          } | null;
          setTags(data?.tags ?? []);
        }
      } finally {
        if (active) {
          setLoaded(true);
        }
      }
    }

    void loadOptions();

    return () => {
      active = false;
    };
  }, []);

  async function saveOrganization(nextFolderId: string, nextTagIds: string[]) {
    setSaving(true);
    setError(null);
    setSavedNotice(false);

    try {
      const response = await fetch(
        `/api/envelopes/${encodeURIComponent(envelopeId)}/organization`,
        {
          body: JSON.stringify({
            folderId: nextFolderId || null,
            tagIds: nextTagIds,
          }),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setError(
          payload?.error ?? "Não foi possível salvar a organização do envelope.",
        );
        return;
      }

      setSavedNotice(true);
    } catch {
      setError("Não foi possível salvar a organização do envelope.");
    } finally {
      setSaving(false);
    }
  }

  function handleFolderChange(nextFolderId: string) {
    setSelectedFolderId(nextFolderId);
    void saveOrganization(nextFolderId, selectedTagIds);
  }

  function handleToggleTag(tagId: string) {
    const nextTagIds = selectedTagIds.includes(tagId)
      ? selectedTagIds.filter((id) => id !== tagId)
      : [...selectedTagIds, tagId];

    setSelectedTagIds(nextTagIds);
    void saveOrganization(selectedFolderId, nextTagIds);
  }

  return (
    <div className="well space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-(--fg)">
          Organização (Pasta e Etiquetas)
        </p>
        {saving ? (
          <span className="text-xs text-(--tertiary)">Salvando...</span>
        ) : savedNotice ? (
          <span className="text-xs font-semibold text-(--success)">Salvo</span>
        ) : null}
      </div>

      {error ? (
        <p className="text-xs font-semibold text-(--danger)" role="alert">
          {error}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-(--secondary)">
            <FolderIcon aria-hidden="true" className="size-3.5" />
            Pasta
          </span>
          <select
            aria-label="Pasta do envelope"
            className="field-input min-h-9 py-1.5 text-sm"
            disabled={disabled || saving || !loaded}
            onChange={(event) => handleFolderChange(event.target.value)}
            value={selectedFolderId}
          >
            <option value="">Sem pasta</option>
            {folders.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.name}
              </option>
            ))}
          </select>
        </label>

        <div className="grid gap-1.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-(--secondary)">
            <TagIcon aria-hidden="true" className="size-3.5" />
            Etiquetas
          </span>
          {!loaded ? (
            <p className="text-xs text-(--tertiary)">Carregando etiquetas...</p>
          ) : tags.length === 0 ? (
            <p className="text-xs text-(--tertiary)">
              Nenhuma etiqueta criada ainda. Crie etiquetas no painel.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {tags.map((tag) => {
                const selected = selectedTagIds.includes(tag.id);

                return (
                  <button
                    aria-pressed={selected}
                    className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition"
                    disabled={disabled || saving}
                    key={tag.id}
                    onClick={() => handleToggleTag(tag.id)}
                    style={{
                      backgroundColor: selected ? tag.color : `${tag.color}14`,
                      borderColor: selected ? tag.color : `${tag.color}40`,
                      color: selected ? "#ffffff" : tag.color,
                    }}
                    type="button"
                  >
                    {selected ? (
                      <CheckIcon aria-hidden="true" className="size-3" />
                    ) : null}
                    {tag.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
