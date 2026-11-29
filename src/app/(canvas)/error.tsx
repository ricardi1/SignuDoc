"use client";

import { StatusPanel } from "@/components/shared/status-panel";

export default function CanvasError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <StatusPanel
        description="Algo deu errado ao abrir este documento. Tente novamente."
        footer={
          <button
            className="btn-quiet min-h-11 px-5"
            onClick={reset}
            type="button"
          >
            Recarregar editor
          </button>
        }
        title="Não foi possível abrir este documento."
        tone="error"
      />
    </div>
  );
}
