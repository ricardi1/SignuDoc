// Error messages for single sign-on redirects back to /login?error=<code>.
// Kept free of server-only imports so both client components and unit tests
// can use it directly.

export type PasswordSignInMode = "fallback" | "off" | "on";

/** What the sign-in page says for an ?error= the provider callback sent. */
export function describeSsoError(
  code: string,
  options?: { passwordSignIn?: PasswordSignInMode },
): string {
  switch (code) {
    case "signup_closed":
    case "signup_domain_not_allowed":
      return "Esse endereço não possui uma conta aqui, e a regra de cadastro deste site não permite criar uma. Fale com um administrador.";
    case "access_denied":
      return "O login foi cancelado.";
    case "email_not_found":
      return "Seu provedor de identidade não compartilhou um endereço de e-mail, portanto não foi possível fazer login. Peça à sua equipe de TI para incluir o atributo de e-mail.";
    case "account_not_linked":
    case "unable_to_link_account":
    case "email_not_verified":
      return (options?.passwordSignIn ?? "on") === "on"
        ? "Já existe uma conta com este endereço aqui, e o e-mail dela precisa ser confirmado antes que você possa usar o login único (SSO). Abra seu e-mail de verificação para confirmar seu endereço ou faça login com sua senha para enviar um novo link e tente o login único novamente. Se seu endereço já estiver confirmado, fale com um administrador."
        : "Já existe uma conta com este endereço aqui, e o e-mail dela precisa ser confirmado antes que você possa usar o login único (SSO). Abra seu e-mail de verificação para confirmar seu endereço e tente o login único novamente. Se seu endereço já estiver confirmado, fale com um administrador.";
    case "account_already_linked_to_different_user":
      return "Este login já está vinculado a uma conta diferente aqui. Fale com um administrador.";
    default:
      return "O login único não foi concluído. Tente novamente.";
  }
}
