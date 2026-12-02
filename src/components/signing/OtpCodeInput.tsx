"use client";

import { useRef, type ClipboardEvent, type KeyboardEvent } from "react";

type OtpCodeInputProps = {
  disabled?: boolean;
  length?: number;
  onChange: (value: string) => void;
  value: string;
};

/**
 * Input de código OTP numérico com 6 caixas individuais:
 * - inputMode="numeric", pattern="[0-9]*", autoComplete="one-time-code"
 * - Avanço automático de foco, retorno com Backspace e suporte a colar o código inteiro.
 */
export function OtpCodeInput({
  disabled = false,
  length = 6,
  onChange,
  value,
}: OtpCodeInputProps) {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const digits = value.replace(/\D/g, "").slice(0, length);

  function focusIndex(index: number) {
    const clamped = Math.max(0, Math.min(length - 1, index));
    inputsRef.current[clamped]?.focus();
    inputsRef.current[clamped]?.select();
  }

  function handleDigitChange(index: number, raw: string) {
    const cleaned = raw.replace(/\D/g, "");
    if (!cleaned) {
      const nextArr = Array.from({ length }, (_, i) => digits[i] ?? "");
      nextArr[index] = "";
      onChange(nextArr.join("").trimEnd());
      return;
    }

    // Se o usuário ou autofill inseriu múltiplos dígitos (ex.: SMS/WhatsApp autofill)
    if (cleaned.length > 1) {
      const merged = cleaned.slice(0, length);
      onChange(merged);
      focusIndex(Math.min(merged.length, length - 1));
      return;
    }

    const nextArr = Array.from({ length }, (_, i) => digits[i] ?? "");
    nextArr[index] = cleaned;
    onChange(nextArr.join(""));

    if (index < length - 1) {
      focusIndex(index + 1);
    }
  }

  function handleKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace") {
      const currentChar = digits[index] ?? "";
      if (!currentChar && index > 0) {
        event.preventDefault();
        const nextArr = Array.from({ length }, (_, i) => digits[i] ?? "");
        nextArr[index - 1] = "";
        onChange(nextArr.join(""));
        focusIndex(index - 1);
      }
    } else if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      focusIndex(index - 1);
    } else if (event.key === "ArrowRight" && index < length - 1) {
      event.preventDefault();
      focusIndex(index + 1);
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "");
    if (!pasted) {
      return;
    }
    event.preventDefault();
    const sliced = pasted.slice(0, length);
    onChange(sliced);
    focusIndex(Math.min(sliced.length, length - 1));
  }

  return (
    <div
      aria-label="Código de verificação de 6 dígitos"
      className="flex items-center justify-between gap-2 sm:justify-start sm:gap-2.5"
    >
      {Array.from({ length }, (_, index) => {
        const char = digits[index] ?? "";
        return (
          <input
            aria-label={`Dígito ${index + 1} de ${length}`}
            autoComplete={index === 0 ? "one-time-code" : "off"}
            className="h-12 w-11 rounded-xl border border-(--border-strong) bg-white text-center text-lg font-extrabold text-(--fg) shadow-xs transition focus:border-(--accent) focus:outline-none focus:ring-2 focus:ring-(--accent)/25 disabled:opacity-50 sm:h-14 sm:w-12 sm:text-xl"
            disabled={disabled}
            inputMode="numeric"
            key={index}
            maxLength={length}
            onChange={(event) => handleDigitChange(index, event.target.value)}
            onKeyDown={(event) => handleKeyDown(index, event)}
            onPaste={handlePaste}
            pattern="[0-9]*"
            ref={(el) => {
              inputsRef.current[index] = el;
            }}
            type="text"
            value={char}
          />
        );
      })}
    </div>
  );
}
