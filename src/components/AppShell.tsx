import Link from "next/link";
import { LogOut } from "lucide-react";
import { NavLinks } from "./NavLinks";
import { MobileNav } from "./MobileNav";
import { ModoPrivado } from "./ModoPrivado";
import { Logo } from "./Logo";
import { ForaDaAssinatura } from "./ForaDaAssinatura";
import { signOut } from "@/app/(app)/dashboard/actions";

// Casca das telas autenticadas: barra lateral fixa no desktop (md+) e barra
// superior com menu deslizante no celular.
export function AppShell({
  email,
  banner,
  children,
}: {
  email: string;
  banner?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="hidden w-60 shrink-0 flex-col gap-6 border-r border-slate-200 bg-white p-4 md:sticky md:top-0 md:flex md:h-screen">
        <div className="px-3 pt-2">
          <Link href="/dashboard" aria-label="Gradatim — ir para o painel" className="inline-block rounded">
            <Logo className="h-8 w-auto" />
          </Link>
        </div>
        <NavLinks />
        <div className="mt-auto flex flex-col gap-2 border-t border-slate-200 pt-4">
          <ModoPrivado />
          <span className="truncate px-1 text-xs text-slate-500" title={email}>
            {email}
          </span>
          <form action={signOut}>
            <button className="btn btn-outline w-full">
              <LogOut className="size-4" aria-hidden />
              Sair
            </button>
          </form>
        </div>
      </aside>

      <MobileNav email={email} />

      <main className="min-w-0 flex-1">
        {banner && <ForaDaAssinatura>{banner}</ForaDaAssinatura>}
        <div className="mx-auto w-full max-w-6xl p-4 sm:p-6 lg:p-8">
          {children}
        </div>
      </main>
    </div>
  );
}
