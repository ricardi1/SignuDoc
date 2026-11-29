import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import {
  CheckIcon,
  ClipboardCheck,
  Globe,
  Link2,
  ShieldCheck,
  XIcon,
} from "lucide-react";

import { Brand, BrandMark } from "@/components/layout/brand";
import { PublicSessionMenu } from "@/components/layout/public-session-menu";
import { PublicLegalFooter } from "@/components/layout/public-legal-links";
import { LandingDashboardPreview } from "@/components/landing/dashboard-preview";
import {
  LandingSessionLoginAction,
  LandingSessionPrimaryAction,
} from "@/components/landing/landing-session-actions";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/cn";

type WorkflowStep = {
  body: string;
  title: string;
};

type FaqItem = {
  answer: string;
  question: string;
};

const workflowSteps: readonly WorkflowStep[] = [
  {
    title: "Envie seu PDF",
    body: "Traga o contrato que você já escreveu. Sem precisar refazer modelos.",
  },
  {
    title: "Adicione signatários",
    body: "Escolha quem assina em primeiro, segundo e terceiro lugar. Cada pessoa é convidada assim que a anterior conclui.",
  },
  {
    title: "Posicione os campos",
    body: "Arraste campos de assinatura, rubrica, data, texto e caixa de seleção na página.",
  },
  {
    title: "Envie e acompanhe",
    body: "Dispare o link de assinatura. Envie lembretes se precisar. Baixe o PDF final.",
  },
] as const;

type ComparisonRow = {
  feature: string;
  signudoc: string | boolean;
  perSeat: string | boolean;
};

const comparisonRows: readonly ComparisonRow[] = [
  {
    feature: "Preço",
    signudoc: "Grátis para sempre",
    perSeat: "Por usuário, todo mês",
  },
  {
    feature: "Envelopes por mês",
    signudoc: "Ilimitados",
    perSeat: "Limitados por plano",
  },
  {
    feature: "Signatários por documento",
    signudoc: "Até 25",
    perSeat: "Varia conforme o plano",
  },
  { feature: "Lembretes", signudoc: true, perSeat: "Apenas planos mais caros" },
] as const;

const faqItems: readonly FaqItem[] = [
  {
    question: "Os signatários precisam de uma conta no SignuDoc?",
    answer:
      "Não. Você entra na sua conta para enviar documentos, mas seus signatários só precisam clicar no link e assinar. Sem cadastro, sem atrito.",
  },
  {
    question: "Quais tipos de campos posso posicionar em um documento?",
    answer:
      "Assinatura, rubrica, data, texto e caixa de seleção. Tudo o que a maioria dos documentos precisa.",
  },
  {
    question: "Posso enviar um lembrete se um signatário estiver demorando?",
    answer:
      "Sim. Clique no botão de lembrete para enviar um aviso. Não precisa reenviar o documento inteiro.",
  },
  {
    question: "O que eu recebo quando todos terminam de assinar?",
    answer:
      "Você recebe o PDF final assinado e um certificado de auditoria inviolável. Baixe os dois em um clique.",
  },
] as const;

type SecurityPillar = {
  body: string;
  icon: LucideIcon;
  title: string;
};

const securityPillars: readonly SecurityPillar[] = [
  {
    title: "Criptografado em repouso e em trânsito",
    body: "Os documentos ficam em armazenamento privado e criptografado. Todas as conexões usam HTTPS com HSTS.",
    icon: ShieldCheck,
  },
  {
    title: "Trilha de auditoria completa",
    body: "Cada visualização, assinatura e recusa é registrada com data, hora e endereço IP. Baixe o certificado em PDF como comprovação.",
    icon: ClipboardCheck,
  },
  {
    title: "Links de assinatura seguros",
    body: "Cada signatário recebe um token criptográfico único. Os links expiram no prazo definido pelo remetente e não podem ser adivinhados nem reutilizados.",
    icon: Link2,
  },
  {
    title: "Código aberto",
    body: "Todo o código-fonte é público. Inspecione o modelo de segurança, audite a lógica ou hospede na sua própria infraestrutura.",
    icon: Globe,
  },
];

const sectionHeadingClassName =
  "text-[clamp(1.875rem,4vw,2.75rem)] font-extrabold leading-[1.08] tracking-[-0.035em] text-(--fg)";
const sectionLeadClassName =
  "mx-auto mt-4 max-w-xl text-[1.0625rem] leading-relaxed text-(--secondary)";

export function LandingShell() {
  return (
    <div className="flex min-h-screen flex-col text-(--fg)">
      <header className="sticky top-0 z-30 bg-[rgba(243,244,248,0.86)] backdrop-blur-md">
        <div className="page-width flex items-center justify-between gap-3 py-3 sm:py-4">
          <Brand href="/" />

          <PublicSessionMenu>
            <nav
              aria-label="Navegação pública"
              className="flex items-center gap-1 sm:gap-2"
            >
              <Link
                className={cn(
                  buttonVariants({ size: "sm", variant: "ghost" }),
                  "px-3 sm:px-4",
                )}
                href="/login"
                prefetch
              >
                Entrar
              </Link>
              <Link
                className={buttonVariants({ size: "sm" })}
                href="/signup"
                prefetch
              >
                Começar grátis
              </Link>
            </nav>
          </PublicSessionMenu>
        </div>
      </header>

      <main className="flex-1">
        <section className="page-width pb-14 pt-12 sm:pt-16 lg:pb-20 lg:pt-20">
          <div
            className="mx-auto max-w-[52rem] text-center"
            data-animate="enter"
          >
            <SectionMarker>Software gratuito de assinatura eletrônica</SectionMarker>

            <h1 className="mx-auto max-w-[18ch] text-[clamp(2.375rem,6vw,4.25rem)] font-extrabold leading-[1.04] tracking-[-0.045em] text-(--fg)">
              Assine PDFs online grátis.{" "}
              <span className="text-(--accent)">Sem pegadinha.</span>
            </h1>

            <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-(--secondary) sm:text-[1.1875rem]">
              Envie um PDF, posicione os campos de assinatura e compartilhe. Só
              isso.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <LandingSessionPrimaryAction />
              <Link
                className={buttonVariants({ size: "lg", variant: "outline" })}
                href="#workflow"
              >
                Veja como funciona
              </Link>
            </div>
          </div>

          <div
            className="mt-12 sm:mt-16"
            data-animate="enter"
            data-animate-delay="1"
          >
            <LandingDashboardPreview />
          </div>
        </section>

        <section className="scroll-mt-20 py-14 lg:py-20" id="workflow">
          <div className="page-width">
            <div className="mx-auto max-w-[40rem] text-center">
              <SectionMarker>Como funciona</SectionMarker>
              <h2 className={sectionHeadingClassName}>
                Quatro passos. Um documento assinado.
              </h2>
              <p className={sectionLeadClassName}>
                Envie um PDF, defina a ordem de assinatura, posicione os campos
                e envie. Seus signatários nem precisam criar uma conta.
              </p>
            </div>

            <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {workflowSteps.map((step, index) => (
                <li className="panel p-6" key={step.title}>
                  <span
                    aria-hidden="true"
                    className="inline-flex size-10 items-center justify-center rounded-xl bg-(--accent-soft) text-[0.9375rem] font-extrabold text-(--accent-ink)"
                  >
                    {index + 1}
                  </span>
                  <h3 className="mt-4 text-lg font-extrabold leading-tight tracking-[-0.02em] text-(--fg)">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-[0.9375rem] leading-relaxed text-(--secondary)">
                    {step.body}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="py-14 lg:py-20">
          <div className="page-width">
            <div className="mx-auto max-w-[40rem] text-center">
              <SectionMarker>Segurança</SectionMarker>
              <h2 className={sectionHeadingClassName}>
                Seus documentos ficam protegidos.
              </h2>
              <p className={sectionLeadClassName}>
                Cada PDF é criptografado, cada ação é registrada e cada link de
                assinatura é protegido criptograficamente. O código é aberto
                para que você possa verificar por conta própria.
              </p>
            </div>

            <div className="mx-auto mt-10 grid max-w-[60rem] gap-4 sm:grid-cols-2">
              {securityPillars.map((pillar) => (
                <SecurityPillarCard
                  body={pillar.body}
                  icon={pillar.icon}
                  key={pillar.title}
                  title={pillar.title}
                />
              ))}
            </div>
          </div>
        </section>

        <section className="py-14 lg:py-20">
          <div className="page-width">
            <div className="mx-auto max-w-[40rem] text-center">
              <SectionMarker>Preços</SectionMarker>
              <h2 className={sectionHeadingClassName}>
                Grátis vence US$ 120 por ano.
              </h2>
              <p className={sectionLeadClassName}>
                Tudo abaixo está incluído. Para sempre. Por R$ 0. Veja como isso
                se compara a um plano tradicional de assinatura eletrônica por
                usuário.
              </p>
            </div>

            <div className="mx-auto mt-10 max-w-[60rem]">
              <ComparisonTable />
            </div>

            <div className="mt-8 flex flex-col items-center gap-3 text-center">
              <LandingSessionPrimaryAction />
              <p className="text-sm text-(--tertiary)">
                Seus signatários nunca precisam criar uma conta.
              </p>
            </div>
          </div>
        </section>

        <section className="py-14 lg:py-20">
          <div className="page-width">
            <div className="mx-auto max-w-[48rem]">
              <div className="text-center">
                <SectionMarker>Perguntas frequentes</SectionMarker>
                <h2 className={sectionHeadingClassName}>Respostas rápidas.</h2>
              </div>
              <div className="mt-8 space-y-3">
                {faqItems.map((item) => (
                  <article
                    className="panel px-6 py-5 sm:px-7"
                    key={item.question}
                  >
                    <h3 className="text-lg font-extrabold leading-snug tracking-[-0.02em] text-(--fg)">
                      {item.question}
                    </h3>
                    <p className="mt-2 text-[0.9375rem] leading-relaxed text-(--secondary)">
                      {item.answer}
                    </p>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="page-width pb-10 pt-6 lg:pb-14">
          <div className="rounded-[2rem] bg-(--accent) px-6 py-14 text-center sm:px-10 lg:py-20">
            <div className="mx-auto max-w-[44rem]">
              <p className="text-sm font-semibold text-white/80">Comece grátis</p>
              <h2 className="mt-3 text-[clamp(2rem,4.5vw,3.25rem)] font-extrabold leading-[1.06] tracking-[-0.04em] text-white">
                Envie seu próximo contrato. Por nossa conta.
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-[1.0625rem] leading-relaxed text-white/85">
                Sem cartão de crédito. Sem taxas por envelope. Basta enviar e
                compartilhar.
              </p>

              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <LandingSessionPrimaryAction tone="inverse" />
                <LandingSessionLoginAction tone="inverse" />
              </div>

              <p className="mt-7 text-sm text-white/75">
                Grátis • signatários não precisam de conta • até 25 signatários
                por documento
              </p>
            </div>
          </div>
        </section>
      </main>

      <PublicLegalFooter />
    </div>
  );
}

function SectionMarker({ children }: { children: string }) {
  return (
    <p className="mb-5 flex justify-center">
      <span className="pill pill-accent px-3.5 py-1 text-[0.8125rem]">
        {children}
      </span>
    </p>
  );
}

function SecurityPillarCard({ body, icon: Icon, title }: SecurityPillar) {
  return (
    <div className="panel flex gap-4 p-6">
      <span
        aria-hidden="true"
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-(--accent-soft) text-(--accent)"
      >
        <Icon className="size-5" strokeWidth={2} />
      </span>
      <div>
        <h3 className="text-[1.0625rem] font-extrabold leading-tight tracking-[-0.02em] text-(--fg)">
          {title}
        </h3>
        <p className="mt-1.5 text-[0.9375rem] leading-relaxed text-(--secondary)">
          {body}
        </p>
      </div>
    </div>
  );
}

function ComparisonTable() {
  return (
    <div className="panel overflow-hidden">
      {/* Desktop table */}
      <div className="hidden p-3 sm:block">
        <table className="w-full border-separate border-spacing-0 text-left">
          <thead>
            <tr>
              <th className="w-[36%] px-5 py-4 text-[0.8125rem] font-semibold text-(--tertiary)">
                Recurso
              </th>
              <th className="w-[32%] rounded-t-2xl bg-(--accent-softer) px-5 py-4 text-center">
                <span className="inline-flex items-center gap-2 text-[1.0625rem] font-extrabold tracking-[-0.02em] text-(--fg)">
                  <BrandMark className="size-6 rounded-[0.5rem]" />
                  SignuDoc
                </span>
              </th>
              <th className="w-[32%] px-5 py-4 text-center">
                <span className="text-[1.0625rem] font-bold tracking-[-0.02em] text-(--tertiary)">
                  Planos por usuário
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {comparisonRows.map((row, index) => (
              <tr key={row.feature}>
                <td className="border-t border-(--border) px-5 py-4 text-[0.9375rem] font-semibold text-(--fg)">
                  {row.feature}
                </td>
                <td
                  className={cn(
                    "border-t border-[rgb(var(--accent-rgb)/0.12)] bg-(--accent-softer) px-5 py-4 text-center",
                    index === comparisonRows.length - 1 && "rounded-b-2xl",
                  )}
                >
                  <ComparisonValue advantage value={row.signudoc} />
                </td>
                <td className="border-t border-(--border) px-5 py-4 text-center text-(--secondary)">
                  <ComparisonValue value={row.perSeat} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile stacked layout */}
      <div className="space-y-3 p-4 sm:hidden">
        {comparisonRows.map((row) => (
          <div className="well overflow-hidden" key={row.feature}>
            <p className="px-4 pb-2 pt-3.5 text-[0.8125rem] font-semibold text-(--tertiary)">
              {row.feature}
            </p>
            <ComparisonMobileRow
              advantage
              label="SignuDoc"
              value={row.signudoc}
            />
            <ComparisonMobileRow label="Planos por usuário" value={row.perSeat} />
          </div>
        ))}
      </div>
    </div>
  );
}

function ComparisonMobileRow({
  advantage = false,
  label,
  value,
}: {
  advantage?: boolean;
  label: string;
  value: string | boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4 px-4 py-3",
        advantage ? "bg-(--accent-softer)" : "text-(--secondary)",
      )}
    >
      <span
        className={cn(
          "text-sm",
          advantage ? "font-extrabold text-(--fg)" : "font-semibold",
        )}
      >
        {label}
      </span>
      <span className="max-w-[58%] text-right">
        <ComparisonValue advantage={advantage} value={value} />
      </span>
    </div>
  );
}

function ComparisonValue({
  advantage = false,
  value,
}: {
  advantage?: boolean;
  value: string | boolean;
}) {
  if (typeof value === "boolean") {
    return value ? (
      <span className="inline-flex size-7 items-center justify-center rounded-full bg-(--success-soft) text-(--success)">
        <CheckIcon aria-hidden="true" className="size-4" strokeWidth={3} />
        <span className="sr-only">Incluído</span>
      </span>
    ) : (
      <span className="inline-flex size-7 items-center justify-center rounded-full bg-(--danger-soft) text-(--danger)">
        <XIcon aria-hidden="true" className="size-4" strokeWidth={3} />
        <span className="sr-only">Não incluído</span>
      </span>
    );
  }

  return (
    <span
      className={cn(
        "text-[0.9375rem] leading-relaxed",
        advantage && "font-extrabold text-(--accent-ink)",
      )}
    >
      {value}
    </span>
  );
}
