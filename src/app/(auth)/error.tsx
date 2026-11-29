"use client";

import { StatusPanel } from "@/components/shared/status-panel";

export default function AuthError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="w-full max-w-[520px]">
      <StatusPanel
        description="Esta página encontrou um erro inesperado. Tente novamente."
        footer={
          <button
            className="btn-quiet min-h-11 px-5"
            onClick={reset}
            type="button"
          >
            Tentar novamente
          </button>
        }
        title="Algo deu errado."
        tone="error"
      />
    </div>
  );
}
