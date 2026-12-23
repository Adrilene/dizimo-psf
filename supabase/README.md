# Supabase local

As migrations em `migrations/` são incrementais e devem ser revisadas em conjunto. Não edite uma migration já aplicada: crie outra com timestamp crescente. Nenhum comando deste guia aponta para o projeto remoto.

## Requisitos e execução

Instale Docker Desktop e a CLI do Supabase. Na raiz do repositório:

```sh
npx supabase start
npx supabase db reset
npx supabase test db
npx supabase functions serve --env-file supabase/.env.local
deno test --allow-env --allow-net supabase/functions/manage-users/workflow_test.ts
```

`db reset` recria apenas o banco local e `supabase test db` executa as suítes pgTAP em `tests/`. O teste Deno de `workflow_test.ts` chama operações reais do Supabase Auth e Database local; ele recusa qualquer URL que não seja localhost. Configure as variáveis locais `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` a partir da saída da CLI, sem gravá-las no repositório. O teste cria usuários e eventos sintéticos; execute `npx supabase db reset` depois para removê-los. A configuração local desabilita cadastro público; confirme também **Authentication → Settings → Allow new users to sign up** desativado no Dashboard remoto antes de habilitar o ambiente.

## Gestão administrativa

A função `manage-users` mantém `verify_jwt = true`. A função interna `process-profile-auth` desativa a validação JWT do gateway e compara o bearer recebido com a `SUPABASE_SERVICE_ROLE_KEY` no backend; configure o job agendado para chamar somente essa função com o segredo armazenado no Vault. Configure os segredos no Supabase Dashboard/CLI, nunca no frontend ou no repositório:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

A service role é usada apenas dentro da Edge Function. `manage-users` valida o JWT e perfil ativo, cria convites pelo Auth Admin e chama o RPC `manage_profile` com o JWT do ator. O banco repete as verificações de papel e comunidade. O coordenador não pode atribuir papel paroquial nem atravessar comunidades.

Cada chamada de `manage_profile` retorna `user_id`, `operation`, `management_version` e o `audit_event_id` daquela operação. O estado desejado e o evento entram na outbox na mesma transação do perfil. Um lease por usuário serializa as chamadas ao Auth; versões obsoletas são marcadas como supersedidas e o worker processa o estado mais recente. A auditoria distingue `deactivation`, `reactivation` e `creation_compensation`, guarda ator, alvo, Auth user ID, timestamps, ação/resultados, erros e conclusão. Perfis autenticados não recebem privilégios de alteração/exclusão, e um trigger impede exclusão e alteração de eventos já concluídos.

Ao desativar um perfil, o RPC grava `profiles.active = false`, bloqueando dados por RLS, e registra um evento/outbox na mesma transação. O worker banirá no Auth e, depois, classificará a operação principal; a limitação de logout global fica separada em `session_revocation_status`. Reativação mantém o perfil inativo, tenta remover o banimento no Auth e só então chama a RPC interna `complete_profile_reactivation`, que exige lease de serviço e revalida ator, alvo, papel, comunidade, versão, evento e estado desejado. Clientes autenticados não têm EXECUTE nessa RPC. Se Auth falhar, o perfil continua bloqueado.

Cada alteração incrementa `profiles.management_version`, copiada ao evento e à outbox. A claim usa `FOR UPDATE SKIP LOCKED` e lease por alvo. Depois da chamada Auth, o finalizador compara lease, versão do perfil e versão desejada da outbox; se outra operação chegou enquanto o Auth respondia, marca o evento antigo como supersedido e drena a versão mais recente antes de liberar a execução. Um worker agendado recupera leases expirados após falha/timeout. Não existe transação distribuída com Auth: falha real da chamada fica parcial; a fila e o worker permitem reconciliar a versão atual.

Para recuperação após encerramento de uma execução, configure no ambiente remoto a extensão `pg_cron`, `pg_net` e Vault. Armazene no Vault os nomes `project_url` e `service_role_key`, então agende o worker, por exemplo a cada minuto:

```sql
select cron.schedule(
  'process-profile-auth-outbox',
  '* * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
      || '/functions/v1/process-profile-auth',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'),
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  );
  $$
);
```

Não substitua os nomes de Vault por valores secretos no arquivo ou no histórico do repositório. O teste Deno é local e usa dados sintéticos; execute `npx supabase db reset` depois.

O Supabase documenta `auth.admin.signOut(jwt, 'global')` para revogar sessões/refresh tokens, mas essa operação exige o JWT válido do usuário alvo; não há operação administrativa documentada que faça a revogação global apenas com o ID. A função administrativa não recebe esse token e não pede ao usuário desativado para iniciar o processo. Portanto, registra `unavailable_without_target_access_token` em vez de alegar revogação. Banimento não revoga sessões existentes. Access tokens já emitidos podem continuar válidos até expirar, mas não passam pela RLS com perfil inativo.

Se o convite no Auth for criado e o RPC do perfil falhar, a Edge Function tenta excluir o usuário Auth. Registra a compensação e o erro original; se a exclusão falhar, retorna `recovery_required: true`, inclui o Auth user ID e erro para recuperação administrativa, e emite log estruturado. Uma falha ao gravar a própria auditoria também aparece na resposta/log; não é tratada como sucesso.

## Comunidades inativas

Comunidades inativas continuam disponíveis para consulta histórica. Inserções de contribuições novas são recusadas por RLS e por trigger, inclusive para chamadas confiáveis que bypassam RLS. Uma nova funcionalidade de movimentação financeira deve repetir essa regra nas próximas migrations.

## Atualização de base preexistente

A migration de integridade exige metadados para toda contribuição já marcada `cancelled`. Se o banco já tiver cancelamentos criados antes desta migration, a aplicação deve parar na validação: revisar e registrar justificativas e autor/data verdadeiros antes de aplicar. Não invente esses dados nem os preencha automaticamente.

## Outbox: retries e garantias de consistência

A migration `20261223000800_profile_auth_retry_reconciliation.sql` trata `profiles.management_version` como versão das transições de acesso. Edições cadastrais com o mesmo valor de `active` não criam evento de ativação/desativação nem trabalho na outbox. A outbox é atualizada somente quando o acesso muda.

O worker verifica primeiro o estado atual da conta Auth e chama `updateUserById` apenas quando há divergência. Após uma alteração, lê o estado de Auth novamente antes de concluir a reativação. `complete_profile_reactivation` e os finalizadores recusam leases expirados. Falhas geram linhas em `profile_auth_sync_attempts`; o retry automático usa backoff de 1, 2, 4 e 8 minutos e para após cinco tentativas totais consecutivas. Um sucesso zera a contagem de falhas. Eventos de operação concluídos não são reescritos; as tentativas ficam registradas separadamente.

O worker agendado também verifica periodicamente itens `idle` (a cada minuto) para comparar o estado desejado do perfil com o estado efetivo do Auth. Isso pode reparar uma chamada externa antiga que termine depois de uma operação mais recente, desde que o worker volte a executar e as chamadas parem de produzir novas divergências. A API do Supabase Auth não oferece escrita condicional por versão: o lease impede finalização obsoleta no banco, mas não cancela nem serializa absolutamente chamadas externas que já foram enviadas. Portanto, a garantia é de detecção e reconciliação eventual, sujeita à disponibilidade do Auth e do worker, e não de consistência instantânea.

`workflow_test.ts` é um teste de integração: usa um stack Supabase local e executa operações reais de criação, banimento e desbloqueio no Auth. O cenário atrasado inclui uma espera controlada antes de uma chamada real ao Auth e verifica a reconciliação posterior. A falha injetada serve para exercitar o retry; o sucesso da recuperação é confirmado por uma chamada real ao Auth local e por leitura posterior do usuário. `access_control.test.sql` é uma suíte pgTAP do banco; os testes de lease validam as funções SQL, sem afirmar que executaram Auth.


Trabalhos em `failed` podem ser reprocessados somente por um perfil ativo `admin_paroquial`, chamando `admin_reprocess_profile_auth_sync(user_id)`. O RPC bloqueia o perfil e a linha da outbox, exige que não haja lease ativo e que a versão da outbox corresponda à versão de acesso do perfil. Ele registra a solicitação em `profile_auth_sync_recovery_events`, mantém as tentativas existentes e permite no máximo três reprocessamentos administrativos. A nova execução usa o `desired_active` mais recente da outbox.
