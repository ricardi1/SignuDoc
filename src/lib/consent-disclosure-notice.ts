// The notice an administrator agrees to before their own words replace the
// standard disclosure signers read. Kept apart from
// electronic-records-disclosure.ts, which runs only on the server, so the
// Organization form can show the same words.

/**
 * The notice an administrator must agree to before saving their own words
 * in place of the standard disclosure. The Organization form shows these
 * words, and the site audit trail keeps the version with each agreement, so
 * change the version whenever the words change.
 */
export const CUSTOM_DISCLOSURE_NOTICE_VERSION = "2026-11-20";

export const CUSTOM_DISCLOSURE_NOTICE = {
  title: "Antes de alterar o que os signatários concordam",
  paragraphs: [
    {
      lead: null,
      text: "O texto padrão informa aos signatários o que a lei E-SIGN exige antes de um consumidor concordar em assinar eletronicamente: que eles podem escolher papel em vez disso, como obter uma cópia em papel, como revogar o consentimento e o que isso significa, e qual dispositivo e software precisam. Se você remover ou alterar qualquer parte disso, as assinaturas e registros eletrônicos dos seus signatários podem não ser válidos sob a E-SIGN ou outras leis onde você ou seus signatários estejam.",
    },
    {
      lead: "Mais uma coisa, de nós para você:",
      text: "somos desenvolvedores de software, não advogados. Nada no SignuDoc, incluindo o texto padrão que fornecemos para seus signatários, constitui aconselhamento jurídico, e não podemos garantir que qualquer redação terá validade jurídica entre você e as pessoas que assinam. Antes de depender disso como parte de um acordo legal, consulte seu próprio departamento jurídico. Eles conhecem o seu negócio e onde seus signatários estão.",
    },
  ],
  agree: "Concordo",
} as const;

/** Shown under the disclosure box in Settings, before anything is saved. */
export const CUSTOM_DISCLOSURE_LEGAL_NOTE =
  "Não somos advogados e nada aqui constitui aconselhamento jurídico, incluindo o texto padrão que fornecemos para seus signatários. Consulte seu próprio departamento jurídico antes de depender de qualquer redação.";

/**
 * A disclosure tidied the way it is stored: the same line endings and the
 * ends trimmed. Empty means there is none.
 */
export function tidyDisclosureText(text: string | null | undefined): string {
  return (text ?? "").replace(/\r\n?/g, "\n").trim();
}
