# Dízimo PSF

Estrutura inicial de uma aplicação web para o projeto Dízimo PSF, criada com React, TypeScript, Vite e Tailwind CSS. Esta etapa contém apenas layout e navegação de apresentação; não há funcionalidades financeiras nem integração com banco de dados.

## Requisitos

- Node.js 22.18+ ou 24+
- npm

## Instalação e execução local

```bash
npm install
npm run dev
```

O Vite exibirá no terminal o endereço local para abrir no navegador (normalmente `http://localhost:5173`).

Copie `.env.example` para `.env.local` quando precisar configurar variáveis de ambiente locais. Não adicione credenciais ou segredos ao repositório. Variáveis com prefixo `VITE_` ficam disponíveis no código do navegador e devem conter somente valores públicos.

Para gerar e visualizar a versão de produção localmente:

```bash
npm run build
npm run preview
```

Para analisar o código e conferir os tipos sem gerar o build:

```bash
npm run lint
npm run typecheck
```

## Estrutura

```text
src/
├── app/                 # composição da aplicação
├── components/layout/   # estrutura compartilhada e navegação
├── features/home/       # tela inicial
├── styles/              # estilos globais e Tailwind
└── main.tsx             # ponto de entrada
.github/workflows/       # publicação automatizada
```

## Publicação no GitHub Pages

O workflow em `.github/workflows/deploy.yml` executa `npm ci`, compila e publica o site automaticamente a cada push na branch `main`; também pode ser executado manualmente. No repositório do GitHub, selecione **Settings → Pages → Build and deployment → GitHub Actions** como origem de publicação. O caminho base do Vite está configurado para o repositório `dizimo-psf`.
