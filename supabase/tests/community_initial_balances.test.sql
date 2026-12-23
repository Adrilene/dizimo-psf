begin;
select plan(27);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at) values
 ('00000000-0000-0000-0000-000000000101','authenticated','authenticated','opening-admin@test.invalid','',now(),now(),now()),
 ('00000000-0000-0000-0000-000000000102','authenticated','authenticated','opening-coord-a@test.invalid','',now(),now(),now()),
 ('00000000-0000-0000-0000-000000000103','authenticated','authenticated','opening-coord-b@test.invalid','',now(),now(),now()),
 ('00000000-0000-0000-0000-000000000104','authenticated','authenticated','opening-treasurer@test.invalid','',now(),now(),now()),
 ('00000000-0000-0000-0000-000000000105','authenticated','authenticated','opening-consulta@test.invalid','',now(),now(),now());
insert into public.communities (id,name) values
 ('12000000-0000-0000-0000-000000000001','Abertura A'),
 ('12000000-0000-0000-0000-000000000002','Abertura B'),
 ('12000000-0000-0000-0000-000000000003','Abertura C'),
 ('12000000-0000-0000-0000-000000000004','Abertura D');
insert into public.profiles (id,full_name,username,role,community_id,active) values
 ('00000000-0000-0000-0000-000000000101','Opening Admin','opening-admin','admin_paroquial',null,true),
 ('00000000-0000-0000-0000-000000000102','Opening Coord A','opening-coord-a','coordenador','12000000-0000-0000-0000-000000000001',true),
 ('00000000-0000-0000-0000-000000000103','Opening Coord B','opening-coord-b','coordenador','12000000-0000-0000-0000-000000000002',true),
 ('00000000-0000-0000-0000-000000000104','Opening Treasurer','opening-treasurer','tesoureiro','12000000-0000-0000-0000-000000000001',true),
 ('00000000-0000-0000-0000-000000000105','Opening Consulta','opening-consulta','consulta','12000000-0000-0000-0000-000000000001',true);
insert into public.dizimistas (id,community_id,full_name) values
 ('22000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000004','Dízimista sem abertura');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000101","role":"authenticated"}',true);
select lives_ok($$select public.register_community_initial_balance('12000000-0000-0000-0000-000000000001','100.25','50.50',current_date,'Saldo contado')$$,'admin cadastra abertura de qualquer comunidade');
select is((select registered_by from public.community_initial_balances where community_id='12000000-0000-0000-0000-000000000001'),'00000000-0000-0000-0000-000000000101'::uuid,'ator é preenchido a partir da sessão');
select throws_ok($$select public.register_community_initial_balance('12000000-0000-0000-0000-000000000001',1,1,current_date,null)$$,'23505',null,'abertura duplicada rejeitada');
select throws_ok($$select public.register_community_initial_balance('12000000-0000-0000-0000-000000000003',-1,0,current_date,null)$$,'23514',null,'valor negativo rejeitado');
select throws_ok($$select public.register_community_initial_balance('12000000-0000-0000-0000-000000000003','NaN',0,current_date,null)$$,'23514',null,'NaN rejeitado');
select throws_ok($$select public.register_community_initial_balance('12000000-0000-0000-0000-000000000003','1.001',0,current_date,null)$$,'23514',null,'mais de duas casas rejeitado');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000103","role":"authenticated"}',true);
select lives_ok($$select public.register_community_initial_balance('12000000-0000-0000-0000-000000000002',0,0,current_date,null)$$,'coordenador cadastra saldo zero da própria comunidade');
select is((select principal_balance::text || ':' || donation_balance::text from public.community_initial_balances where community_id='12000000-0000-0000-0000-000000000002'),'0:0','saldo zero é preservado');
select throws_ok($$select public.register_community_initial_balance('12000000-0000-0000-0000-000000000001',1,1,current_date,null)$$,'42501',null,'coordenador não cadastra saldo de outra comunidade');
select is((select count(*)::integer from public.community_initial_balances),1,'RLS isola leitura do coordenador');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000101","role":"authenticated"}',true);
select is((select count(*)::integer from public.community_initial_balances),2,'admin consulta aberturas de todas as comunidades');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000104","role":"authenticated"}',true);
select throws_ok($$select public.register_community_initial_balance('12000000-0000-0000-0000-000000000001',1,1,current_date,null)$$,'42501',null,'tesoureiro não pode cadastrar');
select is((select count(*)::integer from public.community_initial_balances),1,'tesoureiro pode consultar somente a comunidade vinculada');
select ok(not has_table_privilege('authenticated','public.community_initial_balances','INSERT'),'inserção direta na tabela não é concedida');
select ok(not has_table_privilege('authenticated','public.community_initial_balances','DELETE'),'exclusão física não é concedida');
select ok(not has_table_privilege('authenticated','public.community_initial_balance_corrections','UPDATE') and not has_table_privilege('authenticated','public.community_initial_balance_corrections','DELETE'),'auditoria de correções não pode ser alterada ou excluída');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000105","role":"authenticated"}',true);
select throws_ok($$select public.register_community_initial_balance('12000000-0000-0000-0000-000000000001',1,1,current_date,null)$$,'42501',null,'consulta não pode cadastrar');
select is((select count(*)::integer from public.community_initial_balances),0,'consulta não visualiza dados financeiros individuais');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000101","role":"authenticated"}',true);
select is((select public.correct_community_initial_balance('12000000-0000-0000-0000-000000000001',101,51,'Conferência anterior ao fechamento')->>'status'),'applied','correção antes do fechamento é aplicada');
select is((select principal_balance::text || ':' || donation_balance::text from public.community_initial_balances where community_id='12000000-0000-0000-0000-000000000001'),'101:51','valores atuais refletem correção');
select is((select previous_principal_balance::text || ':' || new_principal_balance::text from public.community_initial_balance_corrections where community_id='12000000-0000-0000-0000-000000000001'),'100.25:101','histórico preserva valores anterior e novo');

reset role;
insert into public.community_financial_period_closures (community_id,competence,closed_by)
values ('12000000-0000-0000-0000-000000000001',date_trunc('month',current_date)::date,'00000000-0000-0000-0000-000000000101');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000101","role":"authenticated"}',true);
select is((select public.correct_community_initial_balance('12000000-0000-0000-0000-000000000001',102,52,'Ajuste após fechamento')->>'status'),'pending_after_closing','após fechamento correção fica pendente e auditada');
select is((select principal_balance::text || ':' || donation_balance::text from public.community_initial_balances where community_id='12000000-0000-0000-0000-000000000001'),'101:51','solicitação posterior não altera saldo nem relatório fechado');
select is((select count(*)::integer from public.community_initial_balance_corrections where community_id='12000000-0000-0000-0000-000000000001'),2,'histórico de correções é append-only');

select throws_ok($$insert into public.tithe_contributions (community_id,dizimista_id,contribution_date,amount,payment_method,created_by) values ('12000000-0000-0000-0000-000000000004','22000000-0000-0000-0000-000000000001',current_date,1,'cash','00000000-0000-0000-0000-000000000101')$$,'23514',null,'movimentação bloqueada antes da abertura');
select lives_ok($$select public.register_community_initial_balance('12000000-0000-0000-0000-000000000004',0,0,current_date,null)$$,'admin pode abrir comunidade sem saldo anterior com zero');
select lives_ok($$insert into public.tithe_contributions (community_id,dizimista_id,contribution_date,amount,payment_method,created_by) values ('12000000-0000-0000-0000-000000000004','22000000-0000-0000-0000-000000000001',current_date,1,'cash','00000000-0000-0000-0000-000000000101')$$,'movimentação permitida após cadastro de abertura');
select * from finish();
rollback;
