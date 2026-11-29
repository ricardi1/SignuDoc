"use client";

import { useEffect, useState } from "react";

// The sites allowed to show SignuDoc's signing page inside their own pages
// (embedded signing, through the API). Administrators only.

const GENERIC_ERROR_MESSAGE = "Algo deu errado. Tente novamente.";
const EMBED_DOCS_URL =
  "https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/api.md#embedded-signing";

type Payload = {
  error?: string;
  origin?: string;
  origins?: Array<{ createdAt: number; origin: string }>;
} | null;

type Change = { method: "DELETE" | "POST"; origin: string };

export function EmbeddingPanel() {
  const [origins, setOrigins] = useState<string[] | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Why the list did not load, kept apart from the errors of a change so
  // that adding or removing a site does not hide it, with a way to retry.
  const [listError, setListError] = useState<string | null>(null);
  // What is being changed, so each button names only its own change.
  const [pending, setPending] = useState<Change | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch("/api/admin/embed-origins", {
          cache: "no-store",
        });
        const payload = (await response.json().catch(() => null)) as Payload;

        if (!cancelled) {
          if (response.ok && payload?.origins) {
            setOrigins(payload.origins.map((entry) => entry.origin));
            setListError(null);
          } else {
            setListError(payload?.error ?? GENERIC_ERROR_MESSAGE);
          }
        }
      } catch {
        if (!cancelled) {
          setListError(GENERIC_ERROR_MESSAGE);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [revision]);

  async function change(method: Change["method"], origin: string) {
    setPending({ method, origin });
    setError(null);

    try {
      const response = await fetch(
        method === "DELETE"
          ? `/api/admin/embed-origins?${new URLSearchParams({ origin }).toString()}`
          : "/api/admin/embed-origins",
        method === "DELETE"
          ? { method }
          : {
              body: JSON.stringify({ origin }),
              headers: { "content-type": "application/json" },
              method,
            },
      );
      const payload = (await response.json().catch(() => null)) as Payload;

      if (!response.ok) {
        setError(payload?.error ?? GENERIC_ERROR_MESSAGE);
        return;
      }

      // The list changes at once, in case reading it again fails.
      if (method === "POST") {
        const added = payload?.origin ?? origin;

        setValue("");
        setOrigins((current) =>
          current && !current.includes(added) ? [...current, added] : current,
        );
      } else {
        setOrigins((current) =>
          current ? current.filter((listed) => listed !== origin) : current,
        );
      }

      setRevision((current) => current + 1);
    } catch {
      setError(GENERIC_ERROR_MESSAGE);
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-5 border-t border-(--border) pt-8">
      <div className="space-y-2">
        <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
          Assinatura incorporada
        </h3>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          Permita que um aplicativo exiba a página de assinatura dentro do seu
          próprio site, para envelopes enviados pela API com{" "}
          <a
            className="font-semibold text-(--accent) underline-offset-4 hover:underline"
            href={EMBED_DOCS_URL}
            rel="noreferrer"
            target="_blank"
          >
            entrega incorporada
          </a>
          . Nenhum convite é enviado por e-mail nesses casos: o aplicativo
          autentica a pessoa e informa quem ela é, portanto liste apenas sites
          em que você confia. Todas as outras páginas do SignuDoc continuam
          impossíveis de incorporar em iframes.
        </p>
      </div>

      <div className="flex max-w-xl flex-wrap items-end gap-3">
        <label className="grid min-w-0 flex-1 gap-1.5">
          <span className="text-[0.8125rem] font-semibold text-(--secondary)">
            Site
          </span>
          <input
            autoComplete="off"
            className="field-input"
            disabled={pending !== null}
            inputMode="url"
            name="embed-origin"
            onChange={(event) => setValue(event.target.value)}
            placeholder="https://app.exemplo.com"
            value={value}
          />
        </label>
        <button
          className="btn-quiet min-h-12 px-5 text-sm"
          disabled={pending !== null || value.trim().length === 0}
          onClick={() => void change("POST", value)}
          type="button"
        >
          {pending?.method === "POST" ? "Adicionando..." : "Permitir site"}
        </button>
      </div>

      {error ? (
        <p className="notice notice-danger max-w-2xl" role="alert">
          {error}
        </p>
      ) : null}

      {listError ? (
        <div
          className="notice notice-danger flex max-w-2xl flex-wrap items-center justify-between gap-2"
          role="alert"
        >
          <span>
            {origins === null
              ? `Não foi possível carregar os sites permitidos. ${listError}`
              : `A lista pode estar desatualizada. ${listError}`}
          </span>
          <button
            className="btn-quiet"
            onClick={() => setRevision((current) => current + 1)}
            type="button"
          >
            Tentar novamente
          </button>
        </div>
      ) : null}

      {origins === null ? null : origins.length === 0 ? (
        <p className="text-sm text-(--secondary)">
          Nenhum site adicionado ainda, portanto a assinatura incorporada está
          desativada.
        </p>
      ) : (
        <ul
          aria-label="Sites permitidos para incorporar assinatura"
          className="grid max-w-2xl gap-2"
        >
          {origins.map((origin) => (
            <li
              className="well flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              key={origin}
            >
              <span className="font-mono text-sm break-all text-(--fg)">
                {origin}
              </span>
              <button
                aria-label={`Remover ${origin}`}
                className="btn-quiet btn-quiet-danger"
                disabled={pending !== null}
                onClick={() => void change("DELETE", origin)}
                type="button"
              >
                {pending?.method === "DELETE" && pending.origin === origin
                  ? "Removendo..."
                  : "Remover"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
