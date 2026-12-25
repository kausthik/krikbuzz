import type { ReactNode } from 'react'

export function Panel({ title, hidden, children }: { title: string; hidden?: boolean; children: ReactNode }) {
  const id = `panel-${title.toLowerCase().replace(/\W+/g, '-')}`
  return (
    <section aria-labelledby={id} className={`${hidden ? 'hidden lg:block' : ''} min-w-0 rounded-lg bg-panel p-4`}>
      <h2 id={id} className="mb-3 text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  )
}

export function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mt-2 rounded-md border border-leather bg-leather/25 px-3 py-2 text-sm">
      {children}
    </p>
  )
}
