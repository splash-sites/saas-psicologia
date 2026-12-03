import { NextResponse } from "next/server";
import { tokenValido } from "@/lib/asaas/webhook";
import { dispararBackup, horasDesde, ultimoBackup } from "@/lib/backup/github";

// Cron diário da Vercel (vercel.json): garante o backup do dia disparando o
// workflow do GitHub, cujo agendamento próprio falha às vezes. Se o GitHub já
// rodou nas últimas 20 h, não dispara de novo.
export async function GET(request: Request) {
  const segredo = process.env.CRON_SECRET;
  const recebido = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!segredo || !tokenValido(recebido, segredo)) {
    return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  }

  const ultimo = await ultimoBackup();
  if (ultimo.ok && ultimo.quando && horasDesde(ultimo.quando) < 20) {
    return NextResponse.json({ disparado: false, motivo: "já rodou hoje" });
  }
  if (!(await dispararBackup())) {
    return NextResponse.json({ erro: "não foi possível disparar o backup" }, { status: 502 });
  }
  return NextResponse.json({ disparado: true });
}
