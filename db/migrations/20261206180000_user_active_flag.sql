-- Adiciona flag de ativação/desativação de contas de usuário (gestão de Usuários e Perfis)

alter table public."user"
  add column if not exists active boolean not null default true;

create index if not exists idx_user_active
  on public."user" (active);
