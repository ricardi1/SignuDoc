"use client";

import { StatusPanel } from "@/components/shared/status-panel";

export default function AppError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <StatusPanel
      description="Algo deu errado ao carregar esta página. Tente novamente."
      footer={
        <button
          className="btn-quiet min-h-11 px-5"
          onClick={reset}
          type="button"
        >
          Tentar novamente
        </button>
      }
      title="Não foi possível carregar esta página."
      tone="error"
    />
  );
}
