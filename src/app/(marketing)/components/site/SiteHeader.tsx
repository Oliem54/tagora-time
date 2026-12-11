import Link from "next/link";
import { marketingConnectionLinks, marketingNavigation } from "./navigation";

type SiteHeaderProps = {
  currentPath?: string;
};

export default function SiteHeader({
  currentPath = "/",
}: SiteHeaderProps) {
  return (
    <header className="sticky top-0 z-30 w-full min-w-0 max-w-full overflow-x-clip border-b border-white/10 bg-slate-950/55 backdrop-blur-2xl">
      <div className="mx-auto flex w-full min-w-0 max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:gap-6 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-4">
          <Link
            href="/"
            className="min-w-0 text-[0.95rem] font-semibold tracking-[0.18em] text-white sm:tracking-[0.32em]"
          >
            TAGORA
          </Link>
          <div className="hidden rounded-full border border-white/12 bg-white/6 px-3 py-1 text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-white/68 lg:inline-flex">
            Operations + commerce
          </div>
        </div>

        <nav className="hidden items-center gap-8 lg:flex">
          {marketingNavigation.map((item) => {
            const active = currentPath === item.href;

            return (
              <Link
                key={item.label}
                href={item.href}
                className={
                  active
                    ? "text-sm font-semibold text-white"
                    : "text-sm font-medium text-white/78 transition hover:text-white"
                }
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <Link
          href={marketingConnectionLinks.root}
          className="inline-flex items-center justify-center rounded-full border border-white/16 bg-white px-4 py-2 text-sm font-semibold text-slate-950 shadow-[0_16px_40px_rgba(255,255,255,0.16)] transition hover:bg-slate-100"
        >
          Connexion
        </Link>
      </div>

      <div className="mx-auto flex w-full min-w-0 max-w-full gap-4 overflow-x-auto px-4 pb-3 sm:px-6 lg:hidden lg:px-8">
        {marketingNavigation.map((item) => {
          const active = currentPath === item.href;

          return (
            <Link
              key={item.label}
              href={item.href}
              className={
                active
                  ? "shrink-0 text-sm font-semibold text-white"
                  : "shrink-0 text-sm font-medium text-white/72 transition hover:text-white"
              }
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </header>
  );
}
