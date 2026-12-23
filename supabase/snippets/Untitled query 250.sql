insert into public.communities (name, patron_saint, active)
values (
  'Comunidade Teste São Francisco',
  'São Francisco de Assis',
  true
)
returning id, name, patron_saint, active, created_at;