// What documents this software may be used for, shown on every install at
// /electronic-signatures and confirmed by the sender before each send. The
// version is stored with each send, so the record shows which list the
// sender confirmed.

export const PERMITTED_USE_VERSION = "2026-11-14";
export const PERMITTED_USE_PATH = "/electronic-signatures";

export type UseSection = { heading: string; items: string[] };

/** Documents the US laws exclude from electronic signature (ESIGN 103, UETA 3). */
export const US_EXCLUDED_DOCUMENTS: string[] = [
  "Testamentos, codicilos e fideicomissos testamentários.",
  "Adoção, divórcio e outras questões de direito de família.",
  "Ordens judiciais, intimações e documentos oficiais de tribunais, como petições e memoriais.",
  "Notificações de inadimplência, execução hipotecária, despejo ou retomada de posse sob contrato de crédito ou locação de residência principal.",
  "Notificações de cancelamento ou encerramento de serviços essenciais (água, aquecimento, energia elétrica).",
  "Notificações de cancelamento ou encerramento de benefícios de seguro saúde ou de vida (excluindo anuidades).",
  "Avisos de recall de produtos e notificações de falha material que coloquem em risco a saúde ou a segurança.",
  "Documentos exigidos para acompanhar o transporte ou manuseio de materiais perigosos, pesticidas ou outras substâncias tóxicas ou perigosas.",
  "A maior parte do Uniform Commercial Code (exceto vendas e arrendamentos), como títulos negociáveis destinados à transferência (por exemplo, notas promissórias).",
  "Qualquer outro documento que a legislação do seu estado ou país exija em papel, com reconhecimento de firma ou testemunhado presencialmente, como muitas escrituras de imóveis.",
];

/** Documents that the EU and member states commonly keep out of simple e-signatures. */
export const EU_LIMITS: string[] = [
  "Contratos que criam ou transferem direitos sobre imóveis (exceto locação), que a maioria dos Estados-membros exige em forma notarial.",
  "Contratos que por lei exigem intervenção judicial, autoridade pública ou tabelião.",
  "Contratos de fiança e garantia prestados por consumidores, e questões de direito de família ou sucessões, em muitos Estados-membros.",
  "Qualquer documento que a lei exija que contenha uma assinatura eletrônica qualificada (QES), a menos que esta instalação tenha um provedor de assinatura e o envelope seja enviado com assinaturas qualificadas, com cada signatário portando um certificado qualificado.",
];

export const WHAT_IT_IS: UseSection = {
  heading: "O que o SignuDoc é",
  items: [
    "Uma ferramenta para acordos comerciais comuns: contratos de compra e venda e de prestação de serviços, acordos de confidencialidade (NDAs), propostas de emprego, pedidos de compra, termos de consentimento e aprovação, e documentos semelhantes.",
    "Nos EUA, as assinaturas feitas aqui são assinaturas eletrônicas sob as leis ESIGN e UETA (e a ESRA de Nova York).",
    "Na UE e no Reino Unido, são assinaturas eletrônicas simples (SES) sob o regulamento eIDAS. Um tribunal não pode recusá-las apenas por serem eletrônicas, mas pode ser necessário comprovar quem assinou. O certificado de auditoria, o PDF selado e o código de acesso ou código por e-mail opcional auxiliam nisso.",
  ],
};

export const WHAT_IT_IS_NOT: UseSection = {
  heading: "O que o SignuDoc não é",
  items: [
    "Não fornece, por padrão, assinatura eletrônica avançada (AdES) ou qualificada (QES) sob o eIDAS. Uma instalação pode adicionar um provedor de assinatura para que o remetente solicite assinaturas avançadas ou qualificadas em nome próprio de cada signatário; sem isso, o selo nos PDFs finalizados é da própria instalação ou, com um certificado de selo adquirido pela organização, um selo eletrônico avançado para a organização, não para os signatários.",
    "Não é um sistema validado para FDA 21 CFR Part 11 por padrão. Um administrador pode ativar o modo Part 11 (signatários assinam com suas próprias contas confirmadas e senha, e cada assinatura exibe seu significado), mas sua organização ainda precisa validar a instalação, elaborar e seguir seus próprios procedimentos e certificar suas assinaturas eletrônicas perante a FDA.",
    "Não é um serviço coberto pela HIPAA. Não envie informações protegidas de saúde a menos que sua organização possua acordos e controles próprios para cada serviço utilizado pela instalação.",
    "Não é um sistema de divulgação ao consumidor além do acordo de registros eletrônicos aceito por cada signatário. Se uma lei exigir a entrega eletrônica de avisos específicos ao consumidor, verifique se as regras próprias dela são cumpridas.",
    "Não constitui aconselhamento jurídico. Quem opera esta instalação decide para quais documentos ela pode ser usada.",
  ],
};
