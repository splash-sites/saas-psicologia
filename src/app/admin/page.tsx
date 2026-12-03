import Link from "next/link";
import { exigirAdmin } from "@/lib/admin/acesso";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatarTamanho } from "@/lib/documentos/tipos";

// Espaço de arquivos do plano do Supabase (projeto todo). Grátis = 1 GB;
// no Pro, 100 GB incluídos: trocar aqui ao mudar de plano.
const ESPACO_DO_PLANO = 1024 * 1024 * 1024;
import { formatarBRL } from "@/lib/financeiro/types";
import {
  porcentagem,
  SITUACAO_CONTA_LABEL,
  SITUACOES_CONTA,
  type Indicadores,
} from "@/lib/admin/usuarios";
import { CabecalhoPagina } from "@/components/CabecalhoPagina";
import { HORAS_BACKUP_ATRASADO, horasDesde, ultimoBackup, type UltimoBackup } from "@/lib/backup/github";

export const metadata = { title: "Visão geral" };

function dataCurta(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

export default async function VisaoGeral() {
  await exigirAdmin();
  const admin = createAdminClient();
  const [{ data, error }, { data: espacoRaw }, backup] = await Promise.all([
    admin.rpc("admin_indicadores"),
    admin.rpc("admin_espaco_documentos"),
    ultimoBackup(),
  ]);
  const espaco = (espacoRaw as { usado: number; arquivos: number; contas: number; cota_conta: number }[] | null)?.[0];
  if (error || !data) {
    return (
      <div className="flex flex-col gap-6">
        <CabecalhoPagina titulo="Visão geral" />
        <p className="alert alert-error">
          Não foi possível calcular os indicadores. Confira se a migration 0028 foi aplicada.
        </p>
      </div>
    );
  }
  const ind = data as Indicadores;
  const n = (s: keyof typeof SITUACAO_CONTA_LABEL) => ind.por_situacao[s] ?? 0;
  const maxSemana = Math.max(1, ...ind.cadastros_semana.map((s) => s.cadastros));

  return (
    <div className="flex flex-col gap-6">
      <CabecalhoPagina titulo="Visão geral" descricao={`${ind.total} contas no total.`} />
      <EstadoBackup backup={backup} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Numero
          rotulo="Pagando"
          valor={String(n("pagando"))}
          sub={
            ind.com_desconto_pagando
              ? `assinatura em dia · ${ind.com_desconto_pagando} com cupom de desconto`
              : "assinatura em dia"
          }
        />
        <Numero
          rotulo="Receita mensal estimada"
          valor={formatarBRL(Number(ind.receita_mensal))}
          sub="já com os descontos de cupom · trimestral ÷ 3, semestral ÷ 6"
        />
        <Numero
          rotulo="Conversão do teste"
          valor={porcentagem(ind.converteram, ind.teste_acabou)}
          sub={`${ind.converteram} de ${ind.teste_acabou} com o teste acabado pagaram`}
        />
        <Numero
          rotulo="Usaram nos últimos 30 dias"
          valor={String(ind.ativas_30_dias)}
          sub={`de ${ind.total} contas`}
        />
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Contas por situação</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {SITUACOES_CONTA.map((s) => (
            <Link
              key={s}
              href={`/admin/usuarios?situacao=${s}`}
              className="card flex flex-col gap-1 hover:border-teal-600"
            >
              <span className="text-xs text-slate-500">{SITUACAO_CONTA_LABEL[s]}</span>
              <span className="text-xl font-semibold text-slate-900">{n(s)}</span>
            </Link>
          ))}
        </div>
      </section>

      {(ind.com_desconto ?? 0) > 0 && (
        <p className="text-sm text-slate-600">
          <Link href="/admin/cupons" className="font-medium text-teal-800 hover:underline">
            {ind.com_desconto} {ind.com_desconto === 1 ? "assinatura veio" : "assinaturas vieram"} com cupom de desconto
          </Link>
          {" "}({ind.com_desconto_pagando ?? 0} pagando hoje).
        </p>
      )}

      <section className="card flex flex-col gap-3 sm:p-6">
        <h2 className="text-lg font-semibold">Novos cadastros por semana</h2>
        <p className="-mt-2 text-xs text-slate-500">&quot;Com cupom&quot; conta os cupons de dias grátis, usados no cadastro.</p>
        <ul className="flex flex-col gap-2 text-sm">
          {ind.cadastros_semana.map((s) => (
            <li key={s.inicio} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-3">
              <span className="text-slate-500">sem. {dataCurta(s.inicio)}</span>
              <span className="h-2 overflow-hidden rounded bg-slate-100" aria-hidden>
                <span
                  className="block h-full rounded bg-teal-700"
                  style={{ width: `${Math.round((s.cadastros / maxSemana) * 100)}%` }}
                />
              </span>
              <span className="text-right text-slate-800 tabular-nums">
                {s.cadastros}
                {s.com_cupom > 0 && <span className="text-slate-500"> · {s.com_cupom} com cupom</span>}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {espaco && (
        <section className="card flex flex-col gap-3 sm:p-6">
          <h2 className="text-lg font-semibold">Documentos (Storage)</h2>
          <p className="text-sm text-slate-700">
            {formatarTamanho(Number(espaco.usado))} de {formatarTamanho(ESPACO_DO_PLANO)} do plano do Supabase (projeto
            todo) · {espaco.arquivos} arquivos em {espaco.contas} {Number(espaco.contas) === 1 ? "conta" : "contas"} ·
            limite por conta: {formatarTamanho(Number(espaco.cota_conta))}
          </p>
          <span className="h-2 overflow-hidden rounded bg-slate-100" aria-hidden>
            <span
              className={`block h-full rounded ${Number(espaco.usado) > ESPACO_DO_PLANO * 0.8 ? "bg-red-600" : "bg-teal-700"}`}
              style={{ width: `${Math.min(100, Math.round((Number(espaco.usado) / ESPACO_DO_PLANO) * 100))}%` }}
            />
          </span>
          {Number(espaco.usado) > ESPACO_DO_PLANO * 0.8 && (
            <p className="text-sm font-medium text-red-700">
              Perto do limite do plano grátis: hora de passar para o Supabase Pro (e subir a cota por conta em
              app_config.documentos_cota_mb).
            </p>
          )}
        </section>
      )}
    </div>
  );
}

// Último backup que deu certo (GitHub Actions → R2). Atrasado em vermelho.
function EstadoBackup({ backup }: { backup: UltimoBackup }) {
  if (!backup.ok) {
    return (
      <p className="alert alert-error">
        {backup.motivo === "sem_token"
          ? "Backup: GITHUB_BACKUP_TOKEN não configurado — não dá para conferir nem disparar o backup diário."
          : "Backup: não foi possível consultar o GitHub agora."}
      </p>
    );
  }
  if (!backup.quando) {
    return <p className="alert alert-error">Backup: nenhuma execução bem-sucedida encontrada no GitHub.</p>;
  }
  const horas = horasDesde(backup.quando);
  const quando = new Date(backup.quando).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  if (horas > HORAS_BACKUP_ATRASADO) {
    return (
      <p className="alert alert-error">
        Backup atrasado: o último que deu certo foi em {quando} (há {Math.floor(horas)} h). Rode em GitHub → Actions
        → Backup → Run workflow e veja o que falhou.
      </p>
    );
  }
  return <p className="text-sm text-slate-600">Último backup: {quando} (há {Math.floor(horas)} h).</p>;
}

function Numero({ rotulo, valor, sub }: { rotulo: string; valor: string; sub: string }) {
  return (
    <div className="card flex flex-col gap-1">
      <span className="text-xs text-slate-500">{rotulo}</span>
      <span className="text-2xl font-semibold text-slate-900">{valor}</span>
      <span className="text-xs text-slate-500">{sub}</span>
    </div>
  );
}
