import { NextResponse } from "next/server";
import { tokenValido } from "@/lib/asaas/webhook";
import { diaEmBrasilia, dispararBackup, ultimoBackup } from "@/lib/backup/github";

// Cron diário da Vercel (vercel.json, fim da tarde): garante o backup do dia
// disparando o workflow do GitHub, cujo agendamento próprio às vezes não roda
// ou roda horas atrasado. Se já houve backup hoje (data de Brasília), não dispara.
export async function GET(request: Request) {
  const segredo = process.env.CRON_SECRET;
  const recebido = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!segredo || !tokenValido(recebido, segredo)) {
    return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  }

  const ultimo = await ultimoBackup();
  if (ultimo.ok && ultimo.quando && diaEmBrasilia(ultimo.quando) === diaEmBrasilia(Date.now())) {
    return NextResponse.json({ disparado: false, motivo: "já rodou hoje" });
  }
  if (!(await dispararBackup())) {
    return NextResponse.json({ erro: "não foi possível disparar o backup" }, { status: 502 });
  }
  return NextResponse.json({ disparado: true });
}
