export function WelcomePanel() {
  return (
    <section className="mx-auto max-w-5xl" aria-labelledby="welcome-title">
      <div className="rounded-[1.5rem] bg-parish-dark px-6 py-9 text-white sm:px-10 sm:py-12 lg:px-14 lg:py-16">
        <div className="max-w-xl"><span className="inline-flex items-center rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs text-white">Seu espaço de gestão</span><h2 id="welcome-title" className="mb-4 mt-6 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">Cuidar da comunidade começa com organização.</h2><p className="m-0 max-w-lg text-sm leading-7 text-white/85 sm:text-base">Estamos preparando um ambiente simples e acolhedor para apoiar o dia a dia da sua comunidade.</p></div>
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <article className="rounded-2xl border border-parish-line bg-white p-5 sm:p-6"><span className="mb-5 grid size-10 place-items-center rounded-xl bg-parish-highlight text-lg text-parish-dark" aria-hidden="true">✧</span><h3 className="mb-2 mt-0 text-sm font-semibold">Um espaço para sua comunidade</h3><p className="m-0 text-sm leading-6 text-parish-muted">A estrutura está pronta para receber, aos poucos, as ferramentas que farão parte do projeto.</p></article>
        <article className="rounded-2xl border border-parish-line bg-white p-5 sm:p-6"><span className="mb-5 grid size-10 place-items-center rounded-xl bg-parish-beige text-lg text-parish-dark" aria-hidden="true">⌁</span><h3 className="mb-2 mt-0 text-sm font-semibold">Feito para ser simples</h3><p className="m-0 text-sm leading-6 text-parish-muted">Uma experiência responsiva, com navegação clara no computador, tablet e celular.</p></article>
      </div>
      <footer className="mt-8 border-t border-parish-line pt-5 text-xs text-parish-medium">Dízimo PSF <span aria-hidden="true">·</span> Estrutura inicial do projeto</footer>
    </section>
  )
}
