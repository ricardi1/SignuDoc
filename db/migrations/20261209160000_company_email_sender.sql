-- Configuração de e-mail por empresa (Microsoft 365 / Microsoft Graph API)
-- Armazena apenas o e-mail remetente da caixa compartilhada e o Reply-To da empresa.
-- Credenciais do App Registration permanecem exclusivamente em variáveis de ambiente.

alter table public.companies
  add column if not exists sender_email varchar(255),
  add column if not exists reply_to_email varchar(255);
