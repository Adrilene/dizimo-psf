# Dízimo PSF

Aplicação web do projeto Dízimo PSF, criada com React, TypeScript, Vite, Tailwind CSS e Supabase. A autenticação e o carregamento do perfil estão integrados; os indicadores financeiros do dashboard continuam sendo dados demonstrativos.

## Requisitos

- Node.js 22.18+ ou 24+
- npm

## Instalação e execução local

```bash
npm install
npm run dev
```

O Vite exibirá no terminal o endereço local para abrir no navegador (normalmente `http://localhost:5173`).

Copie `.env.example` para `.env.local` e informe a URL e a chave anon/publishable pública do projeto Supabase:

```env
VITE_SUPABASE_URL=https://seu-projeto.supabase.co
VITE_SUPABASE_ANON_KEY=sua-chave-publica-anon-ou-publishable
```

As variáveis `VITE_` ficam disponíveis no navegador. Use somente a chave pública anon/publishable; nunca coloque `service_role` ou uma secret key em arquivos `VITE_`, `.env.local`, no frontend ou em logs. Os arquivos `.env` locais são ignorados pelo Git.

O schema guarda o username em `public.profiles.username`, mas Supabase Auth autentica com e-mail ou telefone. A Edge Function `login-with-username` resolve o username para o e-mail da conta ligada pelo `profiles.id` e chama o login de senha do Auth. A service role fica no runtime da Edge Function e não é retornada ao cliente. Cadastre usuários e perfis por um fluxo administrativo confiável; não há cadastro público.

Para desenvolvimento local com o Supabase CLI, mantenha o stack local ativo e sirva a função com os valores locais disponibilizados pelo stack:

```bash
npx supabase start
npx supabase functions serve login-with-username
```

Para o projeto hospedado, publique a Edge Function `login-with-username` com `npx supabase functions deploy login-with-username --no-verify-jwt`. A configuração local também marca essa função com `verify_jwt = false`, pois o login acontece antes da sessão. A função aceita somente POST, valida username e senha e retorna uma mensagem genérica para credenciais inválidas. As variáveis `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` são fornecidas pelo runtime Supabase; não copie a service role para o frontend. A opção `--no-verify-jwt` torna essa função invocável antes do login; por isso, a função não retorna detalhes sobre a existência do username e não deve registrar as credenciais.

Para gerar e visualizar a versão de produção localmente:

```bash
npm run build
npm run preview
```

Para analisar o código e conferir os tipos sem gerar o build:

```bash
npm run lint
npm run typecheck
npm test
```

## Estrutura

```text
src/
├── app/                 # composição da aplicação
├── components/layout/   # estrutura compartilhada e navegação
├── features/auth/       # sessão, perfil, login e proteção de acesso
├── features/home/       # tela inicial
├── lib/supabase/        # cliente centralizado e tipos do schema
├── styles/              # estilos globais e Tailwind
└── main.tsx             # ponto de entrada
supabase/functions/      # Edge Functions do Supabase
.github/workflows/       # publicação automatizada
```

## Publicação no GitHub Pages

O workflow em `.github/workflows/deploy.yml` executa `npm ci`, compila e publica o site automaticamente a cada push na branch `main`; também pode ser executado manualmente. No repositório do GitHub, selecione **Settings → Pages → Build and deployment → GitHub Actions** como origem de publicação. O caminho base do Vite está configurado para o repositório `dizimo-psf`.

## Banco de dados Supabase

As migrations iniciais e as instruções do stack Supabase local estão em [`supabase/README.md`](supabase/README.md). Elas ainda não foram aplicadas ao projeto remoto.
