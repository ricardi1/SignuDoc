import type { Metadata } from "next";

import { LegalInlineText } from "@/components/layout/legal-inline-text";
import { PublicDocumentShell } from "@/components/layout/public-document-shell";
import { requireHostedMode } from "@/lib/hosted-pages";
import { buildLegalContactParts } from "@/lib/legal";
import { findPublicSupportAddress } from "@/lib/public-contact";

export const metadata: Metadata = {
  description:
    "Revise os termos que regem o uso do serviço público de assinatura eletrônica do SignuDoc.",
  title: "Termos de Serviço | SignuDoc",
};

export default async function TermsPage() {
  await requireHostedMode();

  const supportAddress = await findPublicSupportAddress();

  return (
    <PublicDocumentShell
      description="Estes Termos de Serviço regem o seu acesso e uso do SignuDoc. Eles foram elaborados para um produto de assinatura eletrônica em fase inicial nos EUA, destinado a contratos comerciais comuns e fluxos empresariais."
      lastUpdated="21 de março de 2026"
      title="Termos de Serviço"
    >
      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          1. Visão geral
        </h2>
        <p>
          Ao criar uma conta, enviar um documento, disparar um envelope ou
          assinar pelo SignuDoc, você concorda com estes Termos. Se você usar o
          SignuDoc em nome de uma empresa ou outra organização, declara ter
          autoridade para vincular essa organização a estes Termos.
        </p>
        <p>
          O SignuDoc fornece software para preparar, enviar, assinar e armazenar
          registros eletrônicos. O SignuDoc não é um escritório de advocacia,
          não é seu advogado, não fornece aconselhamento jurídico e não
          determina se um documento específico é juridicamente adequado para
          assinatura eletrônica em qualquer jurisdição.
        </p>
        <p>
          Atualmente, o SignuDoc é oferecido para uso por empresas e
          organizações sediadas nos Estados Unidos.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          2. Elegibilidade e autoridade
        </h2>
        <p>
          Você só pode usar o SignuDoc se puder celebrar um contrato vinculativo
          nos termos da lei aplicável e apenas para finalidades comerciais ou
          organizacionais lícitas. Você é responsável por garantir que cada
          remetente, signatário e destinatário tenha autoridade para agir pela
          parte que representa.
        </p>
        <p>
          Você também é responsável por determinar se sua transação exige
          testemunhas, reconhecimento de firma, entrega em papel, regras
          especiais de retenção ou uma forma de assinatura que o SignuDoc não
          oferece.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          3. Uso permitido e documentos excluídos
        </h2>
        <p>
          O SignuDoc destina-se a contratos comerciais comuns e registros
          empresariais equivalentes, como acordos de confidencialidade (NDAs),
          declarações de trabalho, contratos com fornecedores, contratos de
          prestação de serviços, aprovações de compras e documentos empresariais
          similares.
        </p>
        <p>
          Você não deve usar o SignuDoc para documentos ou notificações
          excluídos do escopo permitido do SignuDoc, incluindo:
        </p>
        <ul className="list-disc space-y-2 pl-6">
          <li>testamentos, codicilos e fundos testamentários;</li>
          <li>adoção, divórcio ou outras questões de direito de família;</li>
          <li>
            ordens judiciais, intimações, petições ou outros documentos judiciais
            oficiais;
          </li>
          <li>
            avisos de cancelamento ou interrupção de serviços públicos,
            incluindo água, aquecimento ou energia elétrica;
          </li>
          <li>
            avisos de inadimplência, vencimento antecipado, retomada de posse,
            execução hipotecária, despejo ou direito de purgação da mora
            envolvendo residência principal;
          </li>
          <li>
            cancelamento ou encerramento de benefícios de plano de saúde ou
            seguro de vida;
          </li>
          <li>
            avisos de recall de produtos ou de falha grave de produto com risco
            à saúde ou segurança;
          </li>
          <li>
            documentos exigidos para acompanhar o transporte ou manuseio de
            materiais perigosos, pesticidas ou outros materiais tóxicos ou
            perigosos; e
          </li>
          <li>
            divulgações obrigatórias ao consumidor ou outros fluxos que exijam
            um processo separado de consentimento do consumidor sob a ESIGN
            antes da entrega eletrônica do registro.
          </li>
        </ul>
        <p>
          Se um documento se enquadrar em uma categoria regulada, sensível à
          segurança, de divulgação ao consumidor, planejamento sucessório,
          judicial ou de direito de família, não utilize o SignuDoc para esse
          fluxo. Ao enviar um envelope, você confirma que o documento é um
          contrato comercial comum dentro do uso permitido do SignuDoc.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          4. Responsabilidades do remetente
        </h2>
        <p>
          Os remetentes são responsáveis pelo conteúdo enviado, pela ordem de
          encaminhamento configurada, pelos campos posicionados, pelos
          destinatários convidados e pela suficiência jurídica do processo
          resultante. Você deve possuir os direitos e permissões necessários para
          enviar o documento e solicitar assinaturas de cada destinatário.
        </p>
        <p>
          Você é responsável por manter informações de contato corretas dos
          signatários, evitar envelopes enganosos e garantir que quaisquer
          avisos, divulgações ou procedimentos offline necessários sejam
          tratados fora do SignuDoc quando exigido.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          5. Assinaturas e registros eletrônicos
        </h2>
        <p>
          Para documentos dentro do escopo permitido do SignuDoc, o serviço foi
          projetado para oferecer suporte a assinaturas e registros eletrônicos
          padrão utilizados nos Estados Unidos sob leis como a ESIGN (Electronic
          Signatures in Global and National Commerce Act) e leis estaduais de
          transações eletrônicas como a UETA, quando aplicável.
        </p>
        <p>
          O SignuDoc não fornece assinaturas eletrônicas qualificadas sob o
          regulamento eIDAS e não promete que um fluxo no SignuDoc atenderá a
          regimes específicos de serviços de confiança, certificados, prova de
          identidade ou reconhecimento de firma fora do contexto padrão de
          assinatura eletrônica dos EUA.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          6. Segurança da conta e uso aceitável
        </h2>
        <p>
          Você é responsável por proteger suas credenciais, restringir o acesso
          à sua conta e notificar prontamente o SignuDoc caso suspeite de uso
          não autorizado. Você não pode usar o SignuDoc para violar a lei,
          infringir direitos, transmitir malware, assediar destinatários,
          extrair dados automaticamente, interferir na operação do serviço ou
          tentar burlar controles de acesso ou limites de taxa.
        </p>
        <p>
          Você não pode usar o SignuDoc para se passar por outra pessoa, coletar
          assinaturas por meio de engano ou enviar spam ou mensagens em massa
          não relacionadas a um fluxo real de assinatura.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          7. Alterações no serviço, disponibilidade e registros
        </h2>
        <p>
          O SignuDoc pode alterar, melhorar, suspender ou descontinuar recursos
          a qualquer momento. Podemos introduzir limites de tamanho de
          documento, número de signatários, armazenamento ou retenção à medida
          que o serviço evolui. Também podemos remover conteúdo ou suspender
          contas que aparentem violar estes Termos ou criar risco jurídico,
          operacional ou de segurança.
        </p>
        <p>
          Você deve baixar e manter suas próprias cópias de documentos
          concluídos importantes. O armazenamento hospedado de documentos do
          SignuDoc é um recurso de conveniência e está sujeito às práticas de
          retenção e exclusão descritas na Política de Privacidade.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          8. Propriedade intelectual e seu conteúdo
        </h2>
        <p>
          Entre você e o SignuDoc, você mantém a propriedade dos documentos e
          dados enviados, sujeita aos direitos necessários para que o SignuDoc e
          seus prestadores de serviço hospedem, processem, transmitam, exibam,
          protejam e armazenem esse conteúdo para operar o serviço.
        </p>
        <p>
          O SignuDoc e sua marca, software, interface e materiais relacionados
          são protegidos pelas leis de propriedade intelectual aplicáveis. Salvo
          quando expressamente permitido por lei, você não pode copiar,
          revender, fazer engenharia reversa ou criar obras derivadas do
          serviço.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          9. Suspensão, encerramento e exclusão de conta
        </h2>
        <p>
          Você pode parar de usar o serviço a qualquer momento. O SignuDoc pode
          suspender ou encerrar o acesso se acreditar razoavelmente que você
          violou estes Termos, utilizou o serviço fora do escopo permitido ou
          criou risco de segurança, fraude ou risco jurídico.
        </p>
        <p>
          <LegalInlineText
            parts={buildLegalContactParts("terms_closure", supportAddress)}
          />{" "}
          Antes de encerrar sua conta, baixe todos os documentos que deseja
          manter. Após o encerramento, o SignuDoc poderá oferecer uma janela
          limitada de exportação e, em seguida, excluir arquivos de documentos
          armazenados e registros de envelopes relacionados, exceto informações
          limitadas mantidas para segurança, prevenção a fraudes, conformidade
          legal ou resolução de disputas.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          10. Isenções de responsabilidade
        </h2>
        <p>
          O SignuDoc é fornecido &quot;no estado em que se encontra&quot; e
          &quot;conforme disponível&quot;, na máxima extensão permitida por lei.
          O SignuDoc isenta-se de todas as garantias, expressas, implícitas,
          estatutárias ou de outra natureza, incluindo garantias implícitas de
          comercialização, adequação a uma finalidade específica, titularidade,
          não violação, precisão, disponibilidade ininterrupta e suficiência
          jurídica para qualquer transação específica.
        </p>
        <p>
          O SignuDoc não garante que um fluxo específico será válido em juízo,
          aceito por um órgão regulador ou adequado para um tipo de documento
          regulado ou excluído. Você deve buscar aconselhamento jurídico para
          dúvidas sobre validade de documentos, retenção, divulgações ao
          consumidor, reconhecimento de firma ou requisitos específicos de cada
          jurisdição.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          11. Limitação de responsabilidade
        </h2>
        <p>
          Na máxima extensão permitida por lei, o SignuDoc e suas afiliadas,
          prestadores de serviço, licenciadores e equipe não serão responsáveis
          por quaisquer danos indiretos, incidentais, especiais, consequenciais,
          exemplares ou punitivos, nem por perda de lucros, receitas, fundo de
          comércio, dados ou uso, decorrentes ou relacionados ao serviço ou a
          estes Termos.
        </p>
        <p>
          Na máxima extensão permitida por lei, a responsabilidade total
          agregada do SignuDoc por todas as reclamações decorrentes ou
          relacionadas ao serviço ou a estes Termos não excederá o maior valor
          entre o montante pago por você ao SignuDoc pelo serviço nos 12 meses
          anteriores ao evento que deu origem à reclamação ou cem dólares
          americanos (US$ 100).
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          12. Indenização
        </h2>
        <p>
          Você defenderá, indenizará e isentará o SignuDoc e suas afiliadas,
          prestadores de serviço, licenciadores e equipe contra reclamações,
          perdas, danos, responsabilidades, custos e despesas (incluindo
          honorários advocatícios razoáveis) decorrentes ou relacionados aos
          seus documentos, ao seu uso do serviço, à violação destes Termos ou à
          violação de lei ou de direitos de terceiros.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          13. Lei aplicável e alterações
        </h2>
        <p>
          Exceto quando a lei aplicável exigir o contrário, estes Termos são
          regidos pela legislação federal dos EUA aplicável e pelas leis do
          estado em que o operador do SignuDoc está constituído, sem considerar
          regras de conflito de leis. Você e o SignuDoc concordam com o foro
          exclusivo dos tribunais estaduais ou federais dessa localidade para
          disputas que possam ser levadas à justiça.
        </p>
        <p>
          O SignuDoc pode atualizar estes Termos periodicamente publicando uma
          versão revisada nesta página. Os Termos atualizados entram em vigor na
          data de publicação, salvo indicação de data posterior.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          14. Contato
        </h2>
        <p>
          <LegalInlineText
            parts={buildLegalContactParts("terms_contact", supportAddress)}
          />
        </p>
      </section>
    </PublicDocumentShell>
  );
}
