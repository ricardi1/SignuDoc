import type { Metadata } from "next";

import { LegalInlineText } from "@/components/layout/legal-inline-text";
import { PublicDocumentShell } from "@/components/layout/public-document-shell";
import { requireHostedMode } from "@/lib/hosted-pages";
import { buildLegalContactParts } from "@/lib/legal";
import { findPublicSupportAddress } from "@/lib/public-contact";

export const metadata: Metadata = {
  description:
    "Leia como o SignuDoc coleta, usa, compartilha, retém e protege informações em seu serviço público de assinatura eletrônica.",
  title: "Política de Privacidade | SignuDoc",
};

export default async function PrivacyPage() {
  await requireHostedMode();

  const privacyAddress = await findPublicSupportAddress();

  return (
    <PublicDocumentShell
      description="Esta Política de Privacidade descreve as categorias de informações que o SignuDoc coleta, como usamos e compartilhamos essas informações, os direitos disponíveis aos usuários e como entrar em contato conosco para solicitações de privacidade."
      lastUpdated="25 de março de 2026"
      title="Política de Privacidade"
    >
      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          1. Escopo e desenho do serviço
        </h2>
        <p>
          O SignuDoc é um serviço de assinatura eletrônica focado nos Estados
          Unidos, projetado para contratos comerciais comuns e fluxos
          empresariais semelhantes. Esta Política de Privacidade aplica-se a
          titulares de contas, signatários, visitantes do site e contatos de
          suporte que interagem com o SignuDoc.
        </p>
        <p>
          O SignuDoc não se destina a fluxos de divulgação obrigatória ao
          consumidor que exijam um processo separado de consentimento do
          consumidor sob a ESIGN. Se um remetente utilizar o SignuDoc fora desse
          escopo, continuará responsável por garantir que o fluxo seja
          juridicamente adequado.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          2. Informações que coletamos
        </h2>
        <p>Podemos coletar as seguintes categorias de informações:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong>Informações de conta</strong>, como nome, endereço de
            e-mail, credenciais de senha, status de verificação de e-mail, dados
            de sessão e atualizações de perfil.
          </li>
          <li>
            <strong>Dados de documentos e fluxos</strong>, como PDFs enviados,
            títulos de documentos, contagem de páginas, campos posicionados,
            ordem de encaminhamento de signatários, status do envelope e
            metadados relacionados.
          </li>
          <li>
            <strong>Dados de signatários e assinaturas</strong>, como nomes e
            endereços de e-mail de signatários, valores de assinaturas
            digitadas, imagens de assinaturas desenhadas, datas, textos
            inseridos, caixas de seleção e motivos de recusa.
          </li>
          <li>
            <strong>Dados de auditoria e segurança</strong>, como endereço IP,
            informações do navegador ou dispositivo, carimbos de data e hora,
            identificadores de token, eventos de acesso a registros, envio,
            lembretes, assinatura e trilhas de auditoria geradas pelo sistema.
          </li>
          <li>
            <strong>Dados de suporte e comunicações</strong>, como e-mails
            enviados ao SignuDoc, solicitações de encerramento de conta,
            solicitações de privacidade e feedback sobre acessibilidade ou
            problemas no produto.
          </li>
          <li>
            <strong>Cookies e estado local</strong>, como cookies de
            autenticação, informações de sessão e dados limitados no navegador
            necessários para operar o aplicativo com segurança.
          </li>
        </ul>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          3. De onde vêm as informações
        </h2>
        <p>Coletamos informações diretamente de você quando você:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>cria ou usa uma conta;</li>
          <li>envia ou compartilha um documento;</li>
          <li>conclui, recusa ou baixa um pacote de assinatura;</li>
          <li>
            se comunica conosco por e-mail ou pelos canais de suporte; ou
          </li>
          <li>navega ou interage com o site.</li>
        </ul>
        <p>
          Também geramos informações automaticamente quando o SignuDoc registra
          eventos de auditoria, envia e-mails transacionais, protege sessões,
          aplica limites de taxa ou armazena registros concluídos.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          4. Como usamos as informações
        </h2>
        <p>Podemos usar as informações para:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>criar e gerenciar contas;</li>
          <li>entregar fluxos de assinatura e pacotes de documentos concluídos;</li>
          <li>verificar endereços de e-mail e enviar mensagens transacionais;</li>
          <li>
            manter histórico de envelopes, trilhas de auditoria e registros de
            segurança;
          </li>
          <li>prevenir fraudes, abusos e acessos não autorizados;</li>
          <li>
            responder a solicitações de suporte, privacidade e acessibilidade;
          </li>
          <li>
            cumprir obrigações legais, fazer cumprir contratos e resolver
            disputas; e
          </li>
          <li>
            melhorar a confiabilidade, a segurança e a usabilidade do serviço.
          </li>
        </ul>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          5. Como compartilhamos informações
        </h2>
        <p>
          Podemos compartilhar informações com prestadores de serviço que nos
          ajudam a operar o SignuDoc, como provedores de autenticação,
          armazenamento em nuvem, entrega de e-mail, hospedagem, infraestrutura,
          registros, segurança e suporte ao cliente.
        </p>
        <p>
          Também podemos divulgar informações quando razoavelmente necessário
          para cumprir a lei, responder a ordens judiciais, proteger os direitos
          ou a segurança do SignuDoc, dos usuários ou do público, ou em conexão
          com fusão, aquisição, financiamento ou venda de ativos.
        </p>
        <p>
          O SignuDoc não foi construído como um serviço sustentado por
          publicidade. Se isso mudar, atualizaremos esta Política de Privacidade
          antes de usar informações pessoais de maneira substancialmente
          diferente.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          6. Retenção
        </h2>
        <p>
          Envelopes em rascunho não enviados e seus documentos originais
          enviados podem ser excluídos após um período de inatividade, como 30
          dias sem atividade do remetente.
        </p>
        <p>
          Envelopes concluídos, recusados e cancelados permanecem disponíveis
          enquanto sua conta estiver ativa para que você possa acessar
          documentos assinados e o histórico de auditoria. Também mantemos os
          registros de auditoria e segurança relacionados pelo tempo
          razoavelmente necessário para operar o serviço, prevenir abusos,
          cumprir obrigações legais, resolver disputas e fazer cumprir
          contratos.
        </p>
        <p>
          Se você encerrar sua conta, poderemos oferecer uma janela limitada de
          exportação e, em seguida, excluir os arquivos de documentos
          armazenados e os registros de envelopes relacionados, exceto
          informações limitadas necessárias para segurança, prevenção a fraudes,
          conformidade legal ou resolução de disputas.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          7. Segurança
        </h2>
        <p>
          O SignuDoc emprega salvaguardas administrativas, técnicas e físicas
          projetadas para proteger informações pessoais, incluindo controles de
          acesso autenticados, registro de auditoria, limitação de taxa,
          cabeçalhos de segurança e controles de armazenamento em nuvem. Nenhum
          sistema é perfeitamente seguro e não podemos garantir segurança
          absoluta.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          8. Seus direitos de privacidade
        </h2>
        <p>
          Dependendo de onde você mora e da natureza do seu relacionamento com o
          SignuDoc, você pode ter o direito de:
        </p>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            conhecer ou acessar as informações pessoais que mantemos sobre você;
          </li>
          <li>solicitar a correção de informações incorretas;</li>
          <li>
            solicitar a exclusão de informações, sujeita a exceções legais;
          </li>
          <li>
            receber uma cópia de determinadas informações que possamos fornecer
            manualmente;
          </li>
          <li>
            revogar o consentimento quando o tratamento depender de
            consentimento; e
          </li>
          <li>
            não sofrer discriminação por exercer direitos de privacidade
            aplicáveis.
          </li>
        </ul>
        <p>
          Residentes da Califórnia também podem ter o direito de solicitar as
          categorias e os itens específicos de informações pessoais que
          coletamos sobre eles, solicitar a correção de informações pessoais
          incorretas e solicitar a exclusão, sujeito às exceções aplicáveis.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          9. Como exercer seus direitos
        </h2>
        <p>
          <LegalInlineText
            parts={buildLegalContactParts("privacy_rights", privacyAddress)}
          />
        </p>
        <p>
          Podemos solicitar a verificação da sua identidade antes de atender a
          uma solicitação. Por exemplo, podemos pedir que você confirme o
          controle do endereço de e-mail relevante, identifique atividades
          recentes na conta ou forneça detalhes do envelope suficientes para
          localizar os registros que deseja revisar.
        </p>
        <p>
          Quando a lei da Califórnia se aplicar, buscamos responder dentro de 45
          dias corridos a partir de uma solicitação verificável, podendo
          prorrogar uma vez por mais 45 dias quando permitido por lei. Quando o
          GDPR ou leis semelhantes se aplicarem, buscamos responder dentro de um
          mês, sujeito a prorrogações legais para solicitações complexas ou
          numerosas.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          10. Cookies e armazenamento local
        </h2>
        <p>
          O SignuDoc usa cookies e tecnologias semelhantes principalmente para
          autenticação, continuidade de sessão, segurança e estado básico do
          aplicativo. Também podemos armazenar configurações locais limitadas
          necessárias para o funcionamento do aplicativo, como preferências de
          interface e estado da página em fluxos ativos. Em fluxos de remetente,
          pré-visualizações de PDFs em rascunho podem ficar em cache localmente
          no navegador (IndexedDB) por até 24 horas para melhorar o desempenho
          na preparação de documentos.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          11. Crianças e uso internacional
        </h2>
        <p>
          O SignuDoc não é direcionado a crianças menores de 13 anos e não
          coletamos intencionalmente informações pessoais de crianças por meio
          do serviço. Se você acredita que uma criança nos forneceu informações
          pessoais, entre em contato para que possamos revisar e resolver a
          questão.
        </p>
        <p>
          O SignuDoc é operado para uso empresarial focado nos Estados Unidos.
          Se você acessar o serviço de fora dos Estados Unidos, compreende que
          as informações podem ser processadas e armazenadas nos Estados Unidos
          ou em outros locais onde nossos prestadores de serviço operam.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
          12. Alterações e contato
        </h2>
        <p>
          Podemos atualizar esta Política de Privacidade periodicamente
          publicando uma versão revisada nesta página. Alterações relevantes
          entram em vigor na data de publicação, salvo indicação de data
          posterior.
        </p>
        <p>
          <LegalInlineText
            parts={buildLegalContactParts("privacy_contact", privacyAddress)}
          />
        </p>
      </section>
    </PublicDocumentShell>
  );
}
