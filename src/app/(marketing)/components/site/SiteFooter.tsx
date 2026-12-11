import Link from "next/link";
import { marketingConnectionLinks, marketingNavigation } from "./navigation";

export default function SiteFooter() {
  return (
    <footer className="border-t border-slate-200/80 bg-white/70 px-4 py-8 backdrop-blur sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full min-w-0 max-w-7xl flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-md min-w-0">
          <div className="text-[0.95rem] font-semibold tracking-[0.18em] text-slate-950 sm:tracking-[0.32em]">
            TAGORA
          </div>
          <p className="mt-4 break-words text-sm leading-7 text-slate-600">
            Plateforme de gestion operationnelle et d automatisation commerciale.
          </p>
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-6">
          {marketingNavigation.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className="text-sm font-medium text-slate-600 transition hover:text-slate-950"
            >
              {item.label}
            </Link>
          ))}
          <Link
            href="/mentions-legales"
            className="text-sm font-medium text-slate-600 transition hover:text-slate-950"
          >
            Mentions legales
          </Link>
          <Link
            href="/confidentialite"
            className="text-sm font-medium text-slate-600 transition hover:text-slate-950"
          >
            Confidentialite
          </Link>
          <Link
            href={marketingConnectionLinks.root}
            className="text-sm font-semibold text-slate-950 transition hover:text-slate-700"
          >
            Connexion
          </Link>
        </div>
      </div>
    </footer>
  );
}
