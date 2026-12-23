begin;
select plan(16);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
 ('00000000-0000-0000-0000-000000000001','authenticated','authenticated','admin@test.invalid','',now(),now(),now()),
 ('00000000-0000-0000-0000-000000000002','authenticated','authenticated','coord@test.invalid','',now(),now(),now()),
 ('00000000-0000-0000-0000-000000000003','authenticated','authenticated','inactive@test.invalid','',now(),now(),now());
insert into public.communities (id,name) values
 ('10000000-0000-0000-0000-000000000001','Teste A'),
 ('10000000-0000-0000-0000-000000000002','Teste B');
insert into public.profiles (id,full_name,username,role,community_id,active) values
 ('00000000-0000-0000-0000-000000000001','Admin','admin-test','admin_paroquial',null,true),
 ('00000000-0000-0000-0000-000000000002','Coord','coord-test','coordenador','10000000-0000-0000-0000-000000000001',true),
 ('00000000-0000-0000-0000-000000000003','Inactive','inactive-test','tesoureiro','10000000-0000-0000-0000-000000000001',false);
insert into public.community_initial_balances (community_id,principal_balance,donation_balance,reference_date,registered_by)
values ('10000000-0000-0000-0000-000000000001',0,0,current_date,'00000000-0000-0000-0000-000000000001');
insert into public.dizimistas (id,community_id,full_name) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Pessoa A');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}',true);
select throws_ok($$insert into public.tithe_contributions (community_id,dizimista_id,contribution_date,amount,payment_method,created_by)
 values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',current_date,0,'cash','00000000-0000-0000-0000-000000000001')$$, '23514', null, 'zero rejeitado');
select throws_ok($$insert into public.tithe_contributions (community_id,dizimista_id,contribution_date,amount,payment_method,created_by)
 values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',current_date,-1,'cash','00000000-0000-0000-0000-000000000001')$$, '23514', null, 'negativo rejeitado');
select throws_ok($$insert into public.tithe_contributions (community_id,dizimista_id,contribution_date,amount,payment_method,created_by)
 values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',current_date,'NaN','cash','00000000-0000-0000-0000-000000000001')$$, '23514', null, 'NaN rejeitado');
select throws_ok($$insert into public.tithe_contributions (community_id,dizimista_id,contribution_date,amount,payment_method,created_by)
 values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',current_date,1.001,'cash','00000000-0000-0000-0000-000000000001')$$, '23514', null, 'mais de duas casas rejeitado');
select lives_ok($$insert into public.tithe_contributions (community_id,dizimista_id,contribution_date,amount,payment_method,created_by)
 values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',current_date,12.34,'cash','00000000-0000-0000-0000-000000000001')$$, 'valor decimal válido');

select throws_ok($$update public.tithe_contributions set status='cancelled' where amount=12.34$$, 'P0001', null, 'justificativa obrigatória');
select throws_ok($$update public.tithe_contributions set status='cancelled', cancellation_reason='   ' where amount=12.34$$, 'P0001', null, 'justificativa em branco rejeitada');
update public.tithe_contributions set status='cancelled', cancellation_reason='Lançamento duplicado' where amount=12.34;
select is((select count(*)::integer from public.dizimistas_status where id='20000000-0000-0000-0000-000000000001' and last_valid_contribution_date=current_date),0,'cancelada fora da situação');
select ok((select cancelled_at is not null and cancelled_by='00000000-0000-0000-0000-000000000001' and cancellation_reason='Lançamento duplicado' from public.tithe_contributions where amount=12.34),'metadados automáticos de cancelamento');
select throws_ok($$update public.tithe_contributions set status='valid' where amount=12.34$$, 'P0001', null, 'reativação proibida');
select throws_ok($$delete from public.tithe_contributions where amount=12.34$$, '42501', null, 'exclusão cliente negada');

select throws_ok($$update public.dizimistas set community_id='10000000-0000-0000-0000-000000000002' where id='20000000-0000-0000-0000-000000000001'$$, '42501', null, 'community_id protegido por privilégio');
select ok(not has_column_privilege('authenticated','public.dizimistas','community_id','UPDATE'),'community_id não concedido para update');
select ok(has_column_privilege('authenticated','public.dizimistas','full_name','UPDATE') and has_column_privilege('authenticated','public.dizimistas','phone','UPDATE') and has_column_privilege('authenticated','public.dizimistas','birth_date','UPDATE') and has_column_privilege('authenticated','public.dizimistas','address','UPDATE') and has_column_privilege('authenticated','public.dizimistas','notes','UPDATE'),'somente campos editáveis concedidos');
select ok(not has_column_privilege('authenticated','public.dizimistas','id','UPDATE') and not has_column_privilege('authenticated','public.dizimistas','created_at','UPDATE'),'id e created_at protegidos');
select ok(not has_table_privilege('authenticated','public.profiles','UPDATE'),'profiles sem update direto');

select * from finish();
rollback;
