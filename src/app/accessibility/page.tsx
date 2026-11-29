import type { Metadata } from "next";

import { LegalInlineText } from "@/components/layout/legal-inline-text";
import { PublicDocumentShell } from "@/components/layout/public-document-shell";
import { requireHostedMode } from "@/lib/hosted-pages";
import { buildLegalContactParts } from "@/lib/legal";
import { findPublicSupportAddress } from "@/lib/public-contact";

export const metadata: Metadata = {
  description:
    "Leia a declaração de acessibilidade do SignuDoc, os recursos atuais, as limitações conhecidas e como solicitar assistência.",
  title: "Declaração de Acessibilidade | SignuDoc",
};

export default async function AccessibilityPage() {
  await requireHostedMode();

  const supportAddress = await findPublicSupportAddress();

  return (
    <PublicDocumentShell
      description="O SignuDoc tem o compromisso de melhorar a acessibilidade para pessoas com deficiência. Esta declaração descreve o que é suportado atualmente, as limitações conhecidas em nossa fase inicial e como solicitar assistência ou adaptação."
      lastUpdated="25 de março de 2026"
      title="Declaração de Acessibilidade"
    >
      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Compromisso
        </h2>
        <p>
          Queremos que o SignuDoc seja utilizável pelo maior número possível de
          pessoas, incluindo quem depende de navegação por teclado, leitores de
          tela, zoom ou outras tecnologias assistivas. Adotamos boas práticas de
          acessibilidade e tratamos o feedback sobre acessibilidade como
          prioridade no produto.
        </p>
        <p>
          O SignuDoc ainda é um produto em fase inicial, e algumas partes da
          experiência são mais acessíveis do que outras. Esta declaração busca
          ser transparente sobre o estado atual do produto e sobre a ajuda
          disponível hoje.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          O que funciona melhor atualmente
        </h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            Criação de conta, entrada, painel, configurações e a maioria dos
            formulários fora do canvas utilizam controles semânticos e foram
            projetados para navegação por teclado.
          </li>
          <li>
            A experiência de assinatura usa campos e botões HTML focáveis por
            teclado sobrepostos à pré-visualização do PDF, além de um resumo na
            barra lateral com os campos atribuídos.
          </li>
          <li>
            Mensagens de status, botões e rótulos de formulários são projetados
            para expor textos claros às tecnologias assistivas.
          </li>
        </ul>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Limitações conhecidas
        </h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            A pré-visualização do PDF é renderizada em um canvas e, portanto,
            não constitui uma representação totalmente semântica do documento
            original para leitores de tela.
          </li>
          <li>
            A preparação de documentos pelo remetente atualmente depende
            bastante de arrastar e soltar e posicionamento de campos com
            ponteiro, o que ainda não é um fluxo totalmente acessível para
            usuários cegos ou para alguns usuários que utilizam apenas teclado.
          </li>
          <li>
            Alguns PDFs enviados podem conter imagens digitalizadas, layouts
            complexos ou problemas de acessibilidade de terceiros que o SignuDoc
            não consegue corrigir totalmente na exibição.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Assistência alternativa
        </h2>
        <p>
          <LegalInlineText
            parts={buildLegalContactParts(
              "accessibility_assistance",
              supportAddress,
            )}
          />{" "}
          Conte-nos qual parte do fluxo você está tentando concluir, qual
          tecnologia assistiva utiliza (se sentir conforto em informar) e que
          tipo de adaptação ajudaria.
        </p>
        <p>
          Dependendo da situação, podemos oferecer assistência manual, um canal
          de comunicação alternativo ou outra forma suportada de concluir o
          fluxo.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Padrões e trabalho contínuo
        </h2>
        <p>
          Utilizamos as diretrizes WCAG 2.2 Nível AA como referência prática ao
          planejar melhorias, mas não afirmamos que todas as partes do SignuDoc
          estejam em total conformidade hoje.
        </p>
        <p>
          Nosso foco de curto prazo inclui melhorar a acessibilidade da
          experiência de PDF baseada em canvas, aprimorar o gerenciamento de
          foco em modais, reduzir interações exclusivas de ponteiro e ampliar as
          alternativas compatíveis com teclado.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          Feedback
        </h2>
        <p>
          <LegalInlineText
            parts={buildLegalContactParts(
              "accessibility_feedback",
              supportAddress,
            )}
          />
        </p>
      </section>
    </PublicDocumentShell>
  );
}
