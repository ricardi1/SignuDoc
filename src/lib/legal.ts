export const PUBLIC_COPYRIGHT_YEAR = 2026;

export const publicLegalLinks = [
  {
    href: "/terms",
    longLabel: "Termos de Serviço",
    shortLabel: "Termos",
  },
  {
    href: "/privacy",
    longLabel: "Política de Privacidade",
    shortLabel: "Privacidade",
  },
  {
    href: "/contact",
    longLabel: "Contato",
    shortLabel: "Contato",
  },
] as const;

export const publicFooterLinks = [
  publicLegalLinks[0],
  publicLegalLinks[1],
  {
    href: "/accessibility",
    longLabel: "Declaração de Acessibilidade",
    shortLabel: "Acessibilidade",
  },
  publicLegalLinks[2],
] as const;

export type PublicSupportLink = {
  /** The bare email address shown in text, e.g. "support@example.com". */
  address: string;
  /** The `mailto:` target, stripped of any RFC 5322 display name. */
  href: string;
};

export type LegalInlinePart =
  | { text: string; type: "text" }
  | { address: string; href: string; type: "email" }
  | { href: "/contact"; label: string; type: "contact" };

export type LegalContactPassage =
  | "accessibility_assistance"
  | "accessibility_feedback"
  | "privacy_contact"
  | "privacy_rights"
  | "terms_closure"
  | "terms_contact";

const CONTACT_PAGE_LINK: LegalInlinePart = {
  href: "/contact",
  label: "Contato",
  type: "contact",
};

/**
 * Turns a configured support address (bare email or "Name <email>") into a
 * safe display string and `mailto:` href, or null when unset or invalid.
 */
export function buildPublicSupportLink(
  supportAddress: string | null | undefined,
): PublicSupportLink | null {
  const trimmed = supportAddress?.trim();

  if (!trimmed) {
    return null;
  }

  const angleMatch = /<([^<>]+)>\s*$/.exec(trimmed);
  const bareAddress = (angleMatch?.[1] ?? trimmed).trim();

  if (!bareAddress || !bareAddress.includes("@") || /\s/.test(bareAddress)) {
    return null;
  }

  return {
    address: bareAddress,
    href: `mailto:${bareAddress}`,
  };
}

/**
 * Builds the contact sentences for the hosted legal pages. When no support
 * address is configured yet (for example on a fresh hosted install before
 * setup finishes), every passage points to the Contact page instead of
 * failing or rendering a broken mailto link.
 */
export function buildLegalContactParts(
  passage: LegalContactPassage,
  supportAddress: string | null | undefined,
): LegalInlinePart[] {
  const email = buildPublicSupportLink(supportAddress);
  const emailPart: LegalInlinePart | null = email
    ? { address: email.address, href: email.href, type: "email" }
    : null;

  switch (passage) {
    case "privacy_rights":
      return emailPart
        ? [
            {
              text: "Para solicitar acesso, correção, exclusão ou encerramento de conta, envie um e-mail para ",
              type: "text",
            },
            emailPart,
            {
              text: " ou use o fluxo de solicitação de encerramento de conta no aplicativo quando disponível.",
              type: "text",
            },
          ]
        : [
            {
              text: "Para solicitar acesso, correção, exclusão ou encerramento de conta, envie uma solicitação pela página de ",
              type: "text",
            },
            CONTACT_PAGE_LINK,
            {
              text: " ou use o fluxo de solicitação de encerramento de conta no aplicativo quando disponível.",
              type: "text",
            },
          ];

    case "privacy_contact":
      return emailPart
        ? [
            {
              text: "Dúvidas, solicitações e reclamações sobre privacidade podem ser enviadas para ",
              type: "text",
            },
            emailPart,
            { text: " ou pela página de ", type: "text" },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ]
        : [
            {
              text: "Dúvidas, solicitações e reclamações sobre privacidade podem ser enviadas pela página de ",
              type: "text",
            },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ];

    case "terms_closure":
      return emailPart
        ? [
            {
              text: "Solicitações de encerramento de conta podem ser enviadas pela página de configurações ou entrando em contato com ",
              type: "text",
            },
            emailPart,
            { text: ".", type: "text" },
          ]
        : [
            {
              text: "Solicitações de encerramento de conta podem ser enviadas pela página de configurações ou pela página de ",
              type: "text",
            },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ];

    case "terms_contact":
      return emailPart
        ? [
            {
              text: "Dúvidas sobre estes Termos podem ser enviadas para ",
              type: "text",
            },
            emailPart,
            { text: " ou pela página de ", type: "text" },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ]
        : [
            {
              text: "Dúvidas sobre estes Termos podem ser enviadas pela página de ",
              type: "text",
            },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ];

    case "accessibility_assistance":
      return emailPart
        ? [
            {
              text: "Se você precisar de ajuda para criar, enviar, revisar ou assinar um documento, envie um e-mail para ",
              type: "text",
            },
            emailPart,
            { text: ".", type: "text" },
          ]
        : [
            {
              text: "Se você precisar de ajuda para criar, enviar, revisar ou assinar um documento, entre em contato pela página de ",
              type: "text",
            },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ];

    case "accessibility_feedback":
      return emailPart
        ? [
            {
              text: "Seu feedback sobre acessibilidade nos ajuda a priorizar as correções certas. Se encontrar alguma barreira, envie um e-mail para ",
              type: "text",
            },
            emailPart,
            { text: " ou use a página de ", type: "text" },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ]
        : [
            {
              text: "Seu feedback sobre acessibilidade nos ajuda a priorizar as correções certas. Se encontrar alguma barreira, use a página de ",
              type: "text",
            },
            CONTACT_PAGE_LINK,
            { text: ".", type: "text" },
          ];
  }
}

export function formatLegalInlineParts(
  parts: readonly LegalInlinePart[],
): string {
  return parts
    .map((part) => {
      switch (part.type) {
        case "text":
          return part.text;
        case "email":
          return part.address;
        case "contact":
          return part.label;
      }
    })
    .join("");
}
