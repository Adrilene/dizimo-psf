begin;
select plan(42);
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at)
values
 ('00000000-0000-0000-0000-000000000011','authenticated','authenticated','a@test.invalid','',now(),now(),now()),
 ('00000000-0000-0000-0000-000000000012','authenticated','authenticated','c@test.invalid','',now(),now(),now()),
 ('00000000-0000-0000-0000-000000000013','authenticated','authenticated','t@test.invalid','',now(),now(),now()),
 ('00000000-0000-0000-0000-000000000014','authenticated','authenticated','q@test.invalid','',now(),now(),now()),
 ('00000000-0000-0000-0000-000000000015','authenticated','authenticated','x@test.invalid','',now(),now(),now()),
 ('00000000-0000-0000-0000-000000000016','authenticated','authenticated','target@test.invalid','',now(),now(),now());
insert into public.communities (id,name,active) values
 ('11000000-0000-0000-0000-000000000001','Ativa A',true),
 ('11000000-0000-0000-0000-000000000002','Ativa B',true),
 ('11000000-0000-0000-0000-000000000003','Inativa',true);
insert into public.profiles (id,full_name,username,role,community_id,active) values
 ('00000000-0000-0000-0000-000000000011','Admin','a11','admin_paroquial',null,true),
 ('00000000-0000-0000-0000-000000000012','Coord','c12','coordenador','11000000-0000-0000-0000-000000000001',true),
 ('00000000-0000-0000-0000-000000000013','Treas','t13','tesoureiro','11000000-0000-0000-0000-000000000001',true),
 ('00000000-0000-0000-0000-000000000014','Read','q14','consulta','11000000-0000-0000-0000-000000000001',true),
 ('00000000-0000-0000-0000-000000000015','Off','x15','coordenador','11000000-0000-0000-0000-000000000001',false),
 ('00000000-0000-0000-0000-000000000016','Target','target16','tesoureiro','11000000-0000-0000-0000-000000000001',true);
insert into public.community_initial_balances (community_id,principal_balance,donation_balance,reference_date,registered_by)
values ('11000000-0000-0000-0000-000000000003',0,0,current_date,'00000000-0000-0000-0000-000000000011');
insert into public.dizimistas (id,community_id,full_name) values
 ('21000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001','A'),
 ('21000000-0000-0000-0000-000000000002','11000000-0000-0000-0000-000000000002','B'),
 ('21000000-0000-0000-0000-000000000003','11000000-0000-0000-0000-000000000003','C');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}',true);
insert into public.tithe_contributions (community_id,dizimista_id,contribution_date,amount,payment_method,created_by)
values ('11000000-0000-0000-0000-000000000003','21000000-0000-0000-0000-000000000003',current_date,1,'cash','00000000-0000-0000-0000-000000000011');
reset role;
update public.communities set active=false where id='11000000-0000-0000-0000-000000000003';
create temporary table captured_profile_operations (result jsonb not null);
grant select, insert on captured_profile_operations to authenticated, service_role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}',true);
select is((select count(*)::integer from public.dizimistas),3,'admin vê todas as comunidades');
insert into captured_profile_operations
select public.manage_profile('update','00000000-0000-0000-0000-000000000016','Target','target16','tesoureiro','11000000-0000-0000-0000-000000000001',false);
select is((select result->>'operation' from captured_profile_operations limit 1),'deactivation','RPC identifica desativação');
select is((select active from public.profiles where id='00000000-0000-0000-0000-000000000016'),false,'perfil desativado no banco');
select throws_ok($$select public.complete_profile_reactivation('00000000-0000-0000-0000-000000000016',(select (result->>'audit_event_id')::uuid from captured_profile_operations limit 1),gen_random_uuid(),1)$$,'42501',null,'cliente não pode concluir reativação diretamente');
set local role service_role;
select ok((select (result->>'audit_event_id')::uuid = (select id from public.profile_access_revocation_events where target_user_id='00000000-0000-0000-0000-000000000016' and actor_id='00000000-0000-0000-0000-000000000011') from captured_profile_operations limit 1),'RPC retorna o ID exato da auditoria');
select ok(not has_table_privilege('authenticated','public.profile_access_revocation_events','UPDATE'),'usuários não podem alterar auditoria');
select ok(not has_table_privilege('authenticated','public.profile_access_revocation_events','DELETE'),'usuários não podem excluir auditoria');
set local role authenticated;
select ok(to_regprocedure('public.complete_profile_reactivation(uuid,uuid)') is null,'assinatura antiga de reativação não existe');
select ok(not has_function_privilege('authenticated','public.complete_profile_reactivation(uuid,uuid,uuid,bigint)','EXECUTE')
  and has_function_privilege('service_role','public.complete_profile_reactivation(uuid,uuid,uuid,bigint)','EXECUTE'),
  'somente service_role executa a assinatura atual de reativação');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000016","role":"authenticated"}',true);
select is((select count(*)::integer from public.communities),0,'perfil recém-desativado perde acesso RLS imediatamente');
select is((select count(*)::integer from public.dizimistas),0,'perfil recém-desativado não lê dizimistas');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}',true);
insert into captured_profile_operations
select public.manage_profile('update','00000000-0000-0000-0000-000000000016','Target','target16','tesoureiro','11000000-0000-0000-0000-000000000001',false);
insert into captured_profile_operations
select public.manage_profile('update','00000000-0000-0000-0000-000000000016','Target','target16','tesoureiro','11000000-0000-0000-0000-000000000001',true);
select is((select result->>'operation' from captured_profile_operations order by ctid desc limit 1),'reactivation','RPC identifica reativação');
select is((select active from public.profiles where id='00000000-0000-0000-0000-000000000016'),false,'reativação aguarda confirmação interna do Auth');
insert into captured_profile_operations
select public.manage_profile('update','00000000-0000-0000-0000-000000000016','Target','target16','tesoureiro','11000000-0000-0000-0000-000000000001',false);
select is((select result->>'operation' from captured_profile_operations order by ctid desc limit 1),'deactivation','desativação prevalece sobre reativação pendente');
set local role service_role;
select is((select desired_active from public.profile_auth_sync_queue where user_id='00000000-0000-0000-0000-000000000016'),false,'outbox guarda o último estado desejado');
select is((select count(distinct (result->>'audit_event_id')::uuid)::integer from captured_profile_operations),3,'transições de estado criam eventos distintos');
select is((select count(*)::integer from public.profile_access_revocation_events where target_user_id='00000000-0000-0000-0000-000000000016' and operation='deactivation'),2,'somente transições para inativo geram eventos de desativação');
select is((select count(*)::integer from public.profile_access_revocation_events where target_user_id='00000000-0000-0000-0000-000000000016' and operation='reactivation'),1,'reativação auditada separadamente');
create temporary table captured_expired_lease (result jsonb not null);
grant select, insert on captured_expired_lease to service_role;
insert into captured_expired_lease select public.claim_profile_auth_sync_job('00000000-0000-0000-0000-000000000016');
update public.profile_auth_sync_queue set lease_until=clock_timestamp()-interval '1 second'
 where user_id='00000000-0000-0000-0000-000000000016';
select throws_ok($$select public.complete_profile_reactivation(
 '00000000-0000-0000-0000-000000000016',
 ((select result->>'event_id' from captured_expired_lease limit 1))::uuid,
 ((select result->>'lease_token' from captured_expired_lease limit 1))::uuid,
 ((select (result->>'desired_version')::bigint from captured_expired_lease limit 1)))$$,
 '42501',null,'lease expirado não conclui reativação');
select is((public.finish_profile_auth_sync_job(
 '00000000-0000-0000-0000-000000000016',
 ((select result->>'event_id' from captured_expired_lease limit 1))::uuid,
 ((select result->>'lease_token' from captured_expired_lease limit 1))::uuid,
 ((select (result->>'desired_version')::bigint from captured_expired_lease limit 1)),
 true,null,null,((select (result->>'attempt_no')::integer from captured_expired_lease limit 1)),'unban')->>'status'),
 'lease_lost','finalização recusa lease expirado');
update public.profile_auth_sync_queue set state='failed',attempts=5,lease_token=null,lease_until=null
 where user_id='00000000-0000-0000-0000-000000000016';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000012","role":"authenticated"}',true);
select throws_ok($$select public.admin_reprocess_profile_auth_sync('00000000-0000-0000-0000-000000000016')$$,
 '42501',null,'coordenador não reprocessa trabalho failed');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}',true);
select is((public.admin_reprocess_profile_auth_sync('00000000-0000-0000-0000-000000000016')->>'status'),
 'queued','admin paroquial pode reprocessar trabalho failed');
set local role service_role;
select is((select count(*)::integer from public.profile_auth_sync_recovery_events
 where target_user_id='00000000-0000-0000-0000-000000000016' and attempts_before=5),1,'recuperação administrativa auditada');
select is((select total_attempts::integer from public.profile_auth_sync_queue
 where user_id='00000000-0000-0000-0000-000000000016'),1,'reprocessamento preserva contador/histórico de tentativas');
update public.profile_auth_sync_queue set state='failed',attempts=5,manual_retries=3,lease_token=null,lease_until=null
 where user_id='00000000-0000-0000-0000-000000000016';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}',true);
select throws_ok($$select public.admin_reprocess_profile_auth_sync('00000000-0000-0000-0000-000000000016')$$,
 '54000',null,'recuperação administrativa é limitada a três solicitações');
set local role service_role;
update public.profile_auth_sync_queue set state='pending',attempts=0,manual_retries=1,
 next_attempt_at=clock_timestamp(),lease_token=null,lease_until=null
 where user_id='00000000-0000-0000-0000-000000000016';
create temporary table captured_partial_job (result jsonb not null);
grant select, insert on captured_partial_job to service_role;
insert into captured_partial_job select public.claim_profile_auth_sync_job('00000000-0000-0000-0000-000000000016');
insert into public.profile_auth_sync_attempts (user_id,event_id,attempt_no,auth_action)
select '00000000-0000-0000-0000-000000000016',
  (result->>'event_id')::uuid,(result->>'attempt_no')::integer,'ban'
  from captured_partial_job;
select public.finish_profile_auth_sync_job(
 '00000000-0000-0000-0000-000000000016',
 ((select result->>'event_id' from captured_partial_job limit 1))::uuid,
 ((select result->>'lease_token' from captured_partial_job limit 1))::uuid,
 ((select (result->>'desired_version')::bigint from captured_partial_job limit 1)),
 false,'falha preservada no evento parcial',null,
 ((select (result->>'attempt_no')::integer from captured_partial_job limit 1)),'ban');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}',true);
insert into captured_profile_operations
select public.manage_profile('update','00000000-0000-0000-0000-000000000016','Target','target16','tesoureiro','11000000-0000-0000-0000-000000000001',true);
set local role service_role;
select is((select operation_status from public.profile_access_revocation_events
 where id=((select result->>'event_id' from captured_partial_job limit 1))::uuid),'superseded',
 'evento partial substituído por solicitação posterior');
select is((select auth_action_error from public.profile_access_revocation_events
 where id=((select result->>'event_id' from captured_partial_job limit 1))::uuid),
 'falha preservada no evento parcial','falha original permanece na auditoria');
select is((select superseded_by_event_id from public.profile_access_revocation_events
 where id=((select result->>'event_id' from captured_partial_job limit 1))::uuid),
 ((select result->>'audit_event_id' from captured_profile_operations order by ctid desc limit 1))::uuid,
 'auditoria identifica o evento substituto');
select is((select count(*)::integer from public.profile_auth_sync_attempts
 where event_id=((select result->>'event_id' from captured_partial_job limit 1))::uuid),1,
 'tentativa anterior permanece após substituição');
select is((select desired_active from public.profile_auth_sync_queue where user_id='00000000-0000-0000-0000-000000000016'),
 true,'outbox mantém o estado desejado da solicitação mais recente');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000016","role":"authenticated"}',true);
select is((select count(*)::integer from public.communities),0,'perfil permanece bloqueado até a confirmação interna');
select is((select count(*)::integer from public.dizimistas),0,'RLS não libera dados antes do Auth');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000012","role":"authenticated"}',true);
select is((select count(*)::integer from public.dizimistas),1,'coordenador vê só sua comunidade');
select throws_ok($$select public.manage_profile('create','00000000-0000-0000-0000-000000000099','N','n99','admin_paroquial',null,true)$$,'42501',null,'coordenador não cria admin');
select throws_ok($$select public.manage_profile('create','00000000-0000-0000-0000-000000000099','N','n99','tesoureiro','11000000-0000-0000-0000-000000000002',true)$$,'42501',null,'coordenador não gerencia outra comunidade');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000013","role":"authenticated"}',true);
select throws_ok($$select public.manage_profile('update','00000000-0000-0000-0000-000000000012','N','n12','tesoureiro','11000000-0000-0000-0000-000000000001',true)$$,'42501',null,'tesoureiro não gerencia usuários');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000014","role":"authenticated"}',true);
select is((select count(*)::integer from public.dizimistas),0,'consulta sem dados individuais');
select throws_ok($$select public.manage_profile('update','00000000-0000-0000-0000-000000000012','N','n12','tesoureiro','11000000-0000-0000-0000-000000000001',true)$$,'42501',null,'consulta sem gestão de usuários');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000015","role":"authenticated"}',true);
select is((select count(*)::integer from public.communities),0,'perfil inativo sem acesso');
select throws_ok($$select public.manage_profile('update','00000000-0000-0000-0000-000000000016','Target','target16','tesoureiro','11000000-0000-0000-0000-000000000001',false)$$,'42501',null,'perfil inativo não executa gestão administrativa');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}',true);
select throws_ok($$insert into public.tithe_contributions (community_id,dizimista_id,contribution_date,amount,payment_method,created_by)
 values ('11000000-0000-0000-0000-000000000003','21000000-0000-0000-0000-000000000003',current_date,1,'cash','00000000-0000-0000-0000-000000000011')$$,'P0001',null,'comunidade inativa não aceita movimento');
select is((select count(*)::integer from public.tithe_contributions where community_id='11000000-0000-0000-0000-000000000003'),1,'comunidade inativa preserva leitura histórica');
select * from finish();
rollback;


