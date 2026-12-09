// Teste de requisições: semeia 2 contas (A e B) no Supabase LOCAL, chama cada
// página, rota de API e server action contra um `next dev` já rodando em
// BASE, e imprime uma tabela de status/retorno. Também tenta acessos cruzados
// (A usando ids de B). Recusa qualquer Supabase que não seja local.
//
// Uso: npx supabase start; (next dev -p 3100 com env local e
// ADMIN_EMAIL=teste-a@teste.local); node scripts/api-check.mjs
// A conta A é a administradora do painel /admin; a B, uma psicóloga comum.

import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";

const require = createRequire(import.meta.url);
const { encodeReply } = require("next/dist/compiled/react-server-dom-turbopack/client.edge.js");

const BASE = process.env.BASE ?? "http://localhost:3100";
const WEBHOOK_TOKEN = process.env.ASAAS_WEBHOOK_TOKEN ?? "token-teste-local";
const PASSWORD = "senha-teste-123456";

const bruto = execSync("npx --yes supabase status -o json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const status = JSON.parse(bruto.slice(bruto.indexOf("{"), bruto.lastIndexOf("}") + 1));
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(status.API_URL)) throw new Error("Recusado: Supabase não é local");
const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, { auth: { persistSession: false } });

// ---------- seed ----------
const BRT = "-03:00";
const dia = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() + n * 86400_000));
const slot = (d, h, min = 50) => {
  const i = new Date(`${d}T${h}:00${BRT}`);
  return { inicio: i.toISOString(), fim: new Date(i.getTime() + min * 60000).toISOString() };
};

async function criarUsuario(email, nome) {
  const { data: lista } = await admin.auth.admin.listUsers({ perPage: 10000 });
  const antigo = lista.users.find((u) => u.email === email);
  if (antigo) {
    // limpa dados antigos (tabelas com FK restrict) antes de apagar o usuário.
    // Desde a 0016 a conta só sai depois do prontuário e da própria psicóloga.
    for (const t of ["acessos_prontuario", "documentos", "exportacoes", "lembretes", "evolucoes", "pagamentos", "consultas", "bloqueios", "anamneses", "pacientes", "importacoes"]) {
      await admin.from(t).delete().eq("psicologa_id", antigo.id);
    }
    await admin.from("psicologas").delete().eq("id", antigo.id);
    await admin.auth.admin.deleteUser(antigo.id);
  }
  const { data, error } = await admin.auth.admin.createUser({
    email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: nome },
  });
  if (error) throw error;
  return data.user.id;
}

async function semear(email, nome, offsetHora) {
  const pid = await criarUsuario(email, nome);
  const ins = async (t, row) => {
    const { data, error } = await admin.from(t).insert({ psicologa_id: pid, ...row }).select("id").single();
    if (error) throw new Error(`${t}: ${error.message}`);
    return data.id;
  };
  const paciente = await ins("pacientes", { nome: `Paciente de ${nome}`, telefone: "(51) 99999-8888", email: "p@exemplo.com" });
  const consulta = await ins("consultas", { paciente_id: paciente, modalidade: "presencial", ...slot(dia(1), offsetHora) });
  const consultaPassada = await ins("consultas", { paciente_id: paciente, modalidade: "online", ...slot(dia(-1), offsetHora) });
  const bloqueio = await ins("bloqueios", { ...slot(dia(2), "12:00", 60), motivo: "Almoço" });
  const evolucao = await ins("evolucoes", {
    paciente_id: paciente, consulta_id: consultaPassada, data_sessao: dia(-1),
    demanda: "d", procedimentos: "p", resultados: "r", encaminhamentos: "e",
  });
  const pagamento = await ins("pagamentos", {
    paciente_id: paciente, valor: 150, status: "pendente", data_referencia: dia(0), vencimento: dia(5),
  });
  return { pid, paciente, consulta, consultaPassada, bloqueio, evolucao, pagamento };
}

async function cookieHeader(email) {
  const anon = createClient(status.API_URL, status.ANON_KEY, { auth: { persistSession: false } });
  const { data, error } = await anon.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw error;
  const nome = `sb-${new URL(status.API_URL).hostname.split(".")[0]}-auth-token`;
  const valor = "base64-" + Buffer.from(JSON.stringify(data.session)).toString("base64url");
  const TAM = 3180;
  const partes = valor.length <= TAM ? [[nome, valor]]
    : Array.from({ length: Math.ceil(valor.length / TAM) }, (_, i) => [`${nome}.${i}`, valor.slice(i * TAM, (i + 1) * TAM)]);
  return partes.map(([n, v]) => `${n}=${v}`).join("; ");
}

// ---------- helpers HTTP ----------
const linhas = [];
function registrar(grupo, nome, esperado, r, nota = "") {
  const ok = esperado(r);
  linhas.push({ grupo, nome, status: r.status, destino: r.destino ?? "", ms: r.ms, ok, nota: nota || r.resumo || "" });
}

async function req(path, { cookie, method = "GET", headers = {}, body } = {}) {
  const t = Date.now();
  const res = await fetch(BASE + path, {
    method, body, redirect: "manual",
    headers: { ...(cookie ? { cookie } : {}), ...headers },
  });
  const texto = await res.text();
  const loc = res.headers.get("location") ?? res.headers.get("x-action-redirect") ?? "";
  return {
    status: res.status, ms: Date.now() - t, texto,
    destino: loc.replace(BASE, "").split(";")[0],
    headers: res.headers,
  };
}

// Conteúdo "de verdade" da página: detecta 404 renderizado como página e erros.
// Com loading.tsx (2026-11-25) a página é enviada em streaming: o status 200
// sai antes do notFound(), e o Next marca a resposta com robots noindex. Só
// isso (ou o 404) indica "não encontrado" — o texto da tela vem embutido em
// toda página, não serve.
const NAO_ENCONTRADO_STREAM = /<meta name="robots" content="noindex"\/?>/;
function naoEncontrado(r) {
  return r.status === 404 || NAO_ENCONTRADO_STREAM.test(r.texto);
}

function resumoPagina(r) {
  if (r.status === 404) return "404 (notFound)";
  if (NAO_ENCONTRADO_STREAM.test(r.texto)) return "notFound (streaming)";
  if (/Application error|Unhandled Runtime Error|__next_error__/i.test(r.texto)) return "ERRO de render";
  return "";
}

// ---------- server actions ----------
// Manifest consolidado do `next dev`. Com API_CHECK_BUILD=1, o do `next build`
// (.next/server), para rodar contra `next start` quando já há um `next dev`
// aberto na pasta (o Next só deixa um). Os dois não se misturam: ids de outra
// compilação dão 404.
function acharManifest() {
  return process.env.API_CHECK_BUILD
    ? [join(".next", "server", "server-reference-manifest.json")]
    : [join(".next", "dev", "server", "server-reference-manifest.json")];
}

function idsDasActions() {
  const mapa = {};
  for (const arq of acharManifest()) {
    const m = JSON.parse(readFileSync(arq, "utf8"));
    for (const [id, info] of Object.entries(m.node ?? {})) {
      const nome = info.exportedName;
      const arquivo = info.filename ?? "";
      if (nome) mapa[`${arquivo}#${nome}`] = id;
    }
  }
  return mapa;
}

function actionId(mapa, arquivoParcial, nome) {
  const chave = Object.keys(mapa).find((k) => k.replaceAll("\\", "/").includes(arquivoParcial) && k.endsWith(`#${nome}`));
  return chave ? mapa[chave] : null;
}

async function chamarAction(id, args, { cookie, pagina = "/dashboard" }) {
  const corpo = await encodeReply(args);
  let body = corpo;
  const headers = { "Next-Action": id, Accept: "text/x-component", Origin: BASE };
  if (typeof corpo === "string") headers["Content-Type"] = "text/plain;charset=UTF-8";
  const r = await req(pagina, { cookie, method: "POST", headers, body });
  // Retorno do action: linha "1:{...}" do payload RSC.
  const m = [...r.texto.matchAll(/^1:({.*)$/gm)].pop();
  r.retorno = m ? m[1].slice(0, 160) : "";
  if (r.status >= 500) r.resumo = r.texto.match(/"message":"([^"]{0,160})/)?.[1] ?? "erro 5xx";
  else if (r.destino) r.resumo = `redirect ${r.destino}`;
  else r.resumo = r.retorno;
  return r;
}

const fd = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, String(v)); return f; };

// ---------- execução ----------
const A = await semear("teste-a@teste.local", "Psico A", "09:00");
const B = await semear("teste-b@teste.local", "Psico B", "15:00");
const cA = await cookieHeader("teste-a@teste.local");

const rotasPublicas = ["/login", "/cadastro"];
// Termos e Privacidade ficam só na landing (URLs da tela de consentimento do Google).
const rotasLegais = { "/termos": "https://gradatim.com.br/termos", "/privacidade": "https://gradatim.com.br/privacidade" };
const rotasPrivadas = (x) => [
  "/", "/dashboard", "/agenda", `/agenda?consulta=${x.consulta}`, "/agenda/nova",
  `/agenda/${x.consulta}`, `/agenda/${x.consulta}/editar`, "/agenda/eventos", "/agenda/eventos/novo",
  `/agenda?evento=${x.bloqueio}`, `/agenda/eventos/${x.bloqueio}/editar`, "/agenda/eventos/novo?data=2027-01-04&hora=14:00&voltar=/agenda",
  "/pacientes", "/pacientes/novo", `/pacientes/${x.paciente}`, `/pacientes/${x.paciente}/editar`,
  `/pacientes/${x.paciente}/evolucoes`, `/pacientes/${x.paciente}/evolucoes/nova`,
  `/pacientes/${x.paciente}/evolucoes/${x.evolucao}`, `/pacientes/${x.paciente}/evolucoes/${x.evolucao}/editar`,
  `/pacientes/${x.paciente}/financeiro`, "/financeiro", "/financeiro/a-receber", "/financeiro/previsto", "/financeiro/novo", "/financeiro/historico", `/financeiro/${x.pagamento}`, `/financeiro/${x.pagamento}/editar`,
  "/lembretes", "/assinatura", "/configuracoes", "/configuracoes/importar", `/api/prontuario/${x.paciente}`,
];
const curto = (p) => p.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ":id");

// 1. Sem login
for (const p of rotasPublicas) {
  const r = await req(p);
  r.resumo = resumoPagina(r);
  registrar("GET sem login", p, (x) => x.status === 200, r);
}
for (const [p, destino] of Object.entries(rotasLegais)) {
  const r = await req(p);
  registrar("GET sem login", p, (x) => x.status === 308 && x.destino === destino, r);
}
for (const p of rotasPrivadas(A)) {
  const r = await req(p);
  registrar("GET sem login", curto(p), (x) => x.status >= 300 && x.status < 400 && x.destino.startsWith("/login"), r);
}

// 2. Logado como A (aquece a compilação de todas as páginas -> manifest de actions)
for (const p of rotasPrivadas(A)) {
  const r = await req(p, { cookie: cA });
  r.resumo = resumoPagina(r);
  registrar("GET logado (A)", curto(p), (x) => (p === "/" ? x.status === 307 : x.status === 200 && !x.resumo), r);
}
// Já logada: "Entrar" e "Criar conta" vão direto ao Painel; link de cupom vai à Assinatura.
for (const [p, destino] of [["/login", "/dashboard"], ["/cadastro", "/dashboard"], ["/cadastro?cupom=PSICO30", "/assinatura?cupom=PSICO30"]]) {
  const r = await req(p, { cookie: cA });
  registrar("GET logado (A)", p, (x) => x.status === 307 && x.destino === destino, r);
}

// 3. A tentando abrir ids de B
for (const p of rotasPrivadas(B).filter((p) => /[0-9a-f]{8}-/.test(p))) {
  const r = await req(p, { cookie: cA });
  r.resumo = resumoPagina(r);
  // ?evento=<id de B>: o painel de B não pode abrir (o link "Editar" levaria o id).
  const vazou = r.texto.includes("Paciente de Psico B") || (p.includes("?evento=") && r.texto.includes(`/agenda/eventos/${B.bloqueio}/editar`));
  if (vazou) r.resumo = "VAZOU dado de B";
  // ?consulta=<id> é só o painel lateral da agenda: com id alheio, a página
  // abre normal sem o painel. Basta não vazar.
  const soPainel = p.includes("?consulta=") || p.includes("?evento=");
  registrar("GET A→ids de B", curto(p), (x) => !vazou && (soPainel || naoEncontrado(x) || (x.status >= 300 && x.status < 400)), r);
}

// 3b. Painel /admin: só a administradora (A); para a B, "não encontrada".
const cookieB = await cookieHeader("teste-b@teste.local");
{
  let r = await req("/admin/cupons");
  registrar("ADMIN", "GET /admin/cupons sem login", (x) => x.destino.startsWith("/login"), r);
  for (const p of ["/admin", "/admin/usuarios", `/admin/usuarios/${B.pid}`, "/admin/cupons", "/admin/cupons/novo"]) {
    r = await req(p, { cookie: cA });
    r.resumo = resumoPagina(r);
    registrar("ADMIN", `GET ${curto(p)} (admin)`, (x) => x.status === 200 && !x.resumo, r);
    r = await req(p, { cookie: cookieB });
    registrar("ADMIN", `GET ${curto(p)} (outra conta)`, (x) => x.status === 404, r);
  }
}

// 4. Rotas de API
const webhook = (headers, body) => req("/api/asaas/webhook", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body });
{
  let r = await webhook({}, JSON.stringify({ event: "PAYMENT_CONFIRMED", payment: { id: "pay_1" } }));
  r.resumo = r.texto.slice(0, 80);
  registrar("API", "POST webhook sem token", (x) => x.status === 401, r);
  r = await webhook({ "asaas-access-token": "errado" }, "{}");
  r.resumo = r.texto.slice(0, 80);
  registrar("API", "POST webhook token errado", (x) => x.status === 401, r);
  r = await webhook({ "asaas-access-token": WEBHOOK_TOKEN }, "não é json");
  r.resumo = r.texto.slice(0, 80);
  registrar("API", "POST webhook corpo inválido", (x) => x.status === 400, r);
  r = await webhook({ "asaas-access-token": WEBHOOK_TOKEN }, JSON.stringify({ event: "PAYMENT_CONFIRMED", payment: { id: `pay_${Date.now()}`, subscription: "sub_inexistente", status: "CONFIRMED" } }));
  r.resumo = r.texto.slice(0, 80);
  registrar("API", "POST webhook válido (sub desconhecida)", (x) => x.status === 200, r);
  r = await req("/api/asaas/webhook");
  r.resumo = r.texto.slice(0, 80);
  registrar("API", "GET webhook (método errado)", (x) => x.status === 405 || (x.status >= 300 && x.status < 400), r);

  r = await req("/auth/callback");
  registrar("API", "GET /auth/callback sem code", (x) => x.destino.startsWith("/login"), r);
  r = await req("/auth/callback?code=invalido");
  registrar("API", "GET /auth/callback code inválido", (x) => x.destino.startsWith("/login"), r);
  r = await req("/auth/callback?code=invalido&next=/configuracoes");
  registrar("API", "GET /auth/callback next=/configuracoes", (x) => x.destino.startsWith("/configuracoes"), r);
}

// 4b. Exportação da conta (ZIP de CSVs)
{
  const { unzipSync, strFromU8 } = await import("fflate");
  await admin.from("evolucoes").update({ notas_privadas: "nota privada de A" }).eq("id", A.evolucao);
  let r = await req("/api/exportar");
  registrar("EXPORTAÇÃO", "GET /api/exportar sem login", (x) => x.destino.startsWith("/login"), r);

  const t = Date.now();
  const res = await fetch(BASE + "/api/exportar", { headers: { cookie: cA } });
  const zip = new Uint8Array(await res.arrayBuffer());
  r = { status: res.status, ms: Date.now() - t, destino: "", texto: "" };
  let arquivos = {};
  try { arquivos = unzipSync(zip); } catch { /* não é zip */ }
  const csv = (n) => (arquivos[n] ? strFromU8(arquivos[n]) : "");
  const nomes = Object.keys(arquivos).sort();
  r.resumo = `${nomes.join(", ")} (${zip.length} bytes)`;
  registrar("EXPORTAÇÃO", "GET /api/exportar logado (ZIP com 7 CSVs + LEIA-ME)", (x) =>
    x.status === 200 && nomes.length === 8 && res.headers.get("cache-control") === "no-store", r);

  const tudo = nomes.map(csv).join("\n");
  linhas.push({ grupo: "EXPORTAÇÃO", nome: "contém dados de A (paciente, evolução, nota privada)", status: "", destino: "", ms: "", nota: "",
    ok: csv("pacientes.csv").includes("Paciente de Psico A") && csv("evolucoes.csv").includes("nota privada de A") && csv("pagamentos.csv").includes("150") });
  const t0 = Date.now();
  const resPdf = await fetch(`${BASE}/api/prontuario/${A.paciente}`, { headers: { cookie: cA } });
  const pdf = new Uint8Array(await resPdf.arrayBuffer());
  linhas.push({ grupo: "EXPORTAÇÃO", nome: "prontuário em PDF (download direto)", status: resPdf.status, destino: "", ms: Date.now() - t0,
    nota: `${resPdf.headers.get("content-disposition")} (${pdf.length} bytes)`,
    ok: resPdf.status === 200 && resPdf.headers.get("content-type") === "application/pdf" && String.fromCharCode(...pdf.slice(0, 5)) === "%PDF-" && resPdf.headers.get("cache-control") === "no-store" });
  linhas.push({ grupo: "EXPORTAÇÃO", nome: "não contém nada de B", status: "", destino: "", ms: "", nota: "",
    ok: !tudo.includes("Psico B") && !tudo.includes(B.paciente) });
  linhas.push({ grupo: "EXPORTAÇÃO", nome: "abre no Excel pt-BR (BOM + ;)", status: "", destino: "", ms: "", nota: "",
    // Confere os bytes: o TextDecoder do strFromU8 descarta o BOM ao decodificar.
    ok: arquivos["pacientes.csv"]?.slice(0, 3).join(",") === "239,187,191" && csv("pacientes.csv").replace(/^﻿/, "").startsWith("ID do paciente;Nome;") });
}

// 5. Server actions (A)
const mapa = idsDasActions();
writeFileSync(".action-ids.json", JSON.stringify(mapa, null, 2));
const ag = "agenda/actions", pac = "pacientes/actions", evo = "evolucoes/actions", fin = "financeiro/actions";
const vazio = {};
const casos = [
  // pacientes
  [pac, "criarPaciente", () => [vazio, fd({ nome: "joão da silva", telefone: "51999998888", status: "ativo", aceita_lembretes: "on" })], "ok"],
  [pac, "criarPaciente", () => [vazio, fd({ nome: "" })], "validação"],
  [pac, "criarPaciente", () => [vazio, fd({ nome: "Com Máscara", email: " X@Y.COM ", telefone: "(51) 98888-7777", cpf: "529.982.247-25", status: "ativo" })], "ok (máscara)"],
  [pac, "criarPaciente", () => [vazio, fd({ nome: "M", cpf: "111.111.111-11", telefone: "123" })], "validação"],
  [pac, "atualizarPaciente", () => [A.paciente, vazio, fd({ nome: "Paciente de Psico A", status: "ativo" })], "ok"],
  [pac, "salvarAnamnese", () => [A.paciente, vazio, fd({ demanda: "ansiedade", objetivos: "x", historico: "y" })], "ok"],
  // agenda
  [ag, "criarConsulta", () => [vazio, fd({ paciente_id: A.paciente, data: dia(3), hora: "10:00", duracao_min: 50, modalidade: "online", recorrencia: "nenhuma", ocorrencias: 1 })], "ok"],
  [ag, "criarConsulta", () => [vazio, fd({ paciente_id: A.paciente, data: dia(4), hora: "10:00", duracao_min: 50, modalidade: "presencial", recorrencia: "semanal", ocorrencias: 4 })], "ok (série 4x)"],
  [ag, "criarConsulta", () => [vazio, fd({ paciente_id: A.paciente, data: dia(1), hora: "09:00", duracao_min: 50, modalidade: "online", recorrencia: "nenhuma", ocorrencias: 1 })], "conflito"],
  [ag, "atualizarConsulta", () => [A.consulta, vazio, fd({ data: dia(1), hora: "09:30", duracao_min: 50, modalidade: "presencial", status: "agendada" })], "ok"],
  [ag, "definirConfirmacao", () => [A.consulta, true, "/agenda", fd({})], "ok"],
  [ag, "remarcarConsulta", () => [A.consulta, dia(5), "15:15"], "ok (arrastar)"],
  [ag, "remarcarConsulta", () => [A.consulta, dia(3), "10:00"], "conflito"],
  [ag, "remarcarConsulta", () => [A.consulta, dia(-1), "15:00"], "passado"],
  [ag, "remarcarConsulta", () => [A.consultaPassada, dia(5), "17:00"], "sessão passada"],
  [ag, "remarcarConsulta", () => [A.consulta, dia(5), "25:00"], "validação"],
  [ag, "excluirConsultaCancelada", () => [A.consulta, "/agenda"], "não cancelada"],
  [ag, "trocarModalidade", () => [A.consulta, "online", "/agenda", fd({})], "ok"],
  [ag, "salvarAnotacoesSessao", () => [A.consulta, vazio, fd({ anotacoes_sessao: "retomar o tema do trabalho" })], "ok"],
  [ag, "salvarAnotacoesSessao", () => [A.consulta, vazio, fd({ anotacoes_sessao: "a".repeat(20001) })], "validação"],
  [ag, "levarAnotacaoParaProxima", () => [A.consulta, vazio, fd({})], "ok"],
  [ag, "definirStatusConsulta", () => [A.consultaPassada, "realizada", "/agenda", fd({})], "ok"],
  [ag, "sincronizarConsultaAgora", () => [A.consulta, fd({})], "ok (Google off)"],
  [ag, "criarBloqueio", () => [vazio, fd({ data: dia(6), hora_inicio: "08:00", hora_fim: "09:00", motivo: "x" })], "ok"],
  [ag, "criarBloqueio", () => [vazio, fd({ data: dia(6), hora_inicio: "10:00", hora_fim: "11:00", motivo: "Supervisão", online: "on", voltar: "/agenda" })], "ok (com Meet)"],
  [ag, "atualizarBloqueio", () => [A.bloqueio, vazio, fd({ data: dia(2), hora_inicio: "12:00", hora_fim: "13:00", motivo: "Almoço longo", online: "on", cancelar_consultas: "on" })], "ok"],
  [ag, "excluirBloqueio", () => [A.bloqueio, fd({})], "ok"],
  // evoluções
  [evo, "criarEvolucao", () => [A.paciente, vazio, fd({ data_sessao: dia(0), demanda: "d", procedimentos: "p", resultados: "r", encaminhamentos: "e" })], "ok"],
  [evo, "criarEvolucao", () => [A.paciente, vazio, fd({ data_sessao: dia(0), demanda: "", procedimentos: "", resultados: "", encaminhamentos: "" })], "validação"],
  [evo, "atualizarEvolucao", () => [A.paciente, A.evolucao, vazio, fd({ data_sessao: dia(-1), demanda: "d2", procedimentos: "p", resultados: "r", encaminhamentos: "e" })], "ok"],
  // financeiro
  [fin, "criarPagamento", () => [vazio, fd({ paciente_id: A.paciente, valor: "200", situacao: "recebido", data_referencia: dia(0), data_pagamento: dia(0), forma_pagamento: "pix" })], "ok"],
  [fin, "criarPagamento", () => [vazio, fd({ paciente_id: A.paciente, valor: "0", situacao: "a_receber", data_referencia: dia(0) })], "validação"],
  [fin, "atualizarPagamento", () => [A.pagamento, vazio, fd({ paciente_id: A.paciente, valor: "180", situacao: "a_receber", data_referencia: dia(0), vencimento: dia(7) })], "ok"],
  [fin, "marcarComoPago", () => [A.pagamento, vazio, fd({ data_pagamento: dia(0), forma_pagamento: "pix" })], "ok"],
  [fin, "desfazerBaixa", () => [A.pagamento, "", fd({})], "ok"],
  [fin, "darBaixaEmLote", () => [A.paciente, [A.pagamento], dia(0), "pix"], "ok"],
  [fin, "desfazerBaixaEmLote", () => [[{ id: A.pagamento, forma: null }], dia(0)], "ok"],
  [fin, "darBaixaEmLote", () => [A.paciente, [], dia(0), ""], "validação"],
  [fin, "registrarPagamentoConsulta", () => [A.consulta, dia(0), "pix"], "validação"],
  [fin, "darBaixaEmLote", () => [A.paciente, [A.pagamento], "31/02/2026", ""], "validação"],
  [fin, "marcarComoPago", () => [A.pagamento, vazio, fd({ data_pagamento: dia(0), forma_pagamento: "pix" })], "ok"],
  [fin, "desmarcarComoPago", () => [A.pagamento, fd({})], "ok"],
  // lembretes / configurações
  ["lembretes/actions", "marcarLembreteEnviado", () => [A.consulta], "ok"],
  ["configuracoes/actions", "salvarPreferenciasLembrete", () => [vazio, fd({ antecedencia_horas: 24, mensagem_template: "Olá {nome}", convite_google: "on" })], "ok"],
  ["configuracoes/actions", "salvarPreferenciasLembrete", () => [vazio, fd({ antecedencia_horas: 999, mensagem_template: "" })], "validação"],
  ["configuracoes/actions", "salvarHorarioAtendimento", () => [vazio, fd({ ativo_1: "on", inicio_1: "08:00", fim_1: "18:00", inicio_0: "08:00", fim_0: "20:00" })], "ok"],
  ["configuracoes/actions", "salvarHorarioAtendimento", () => [vazio, fd({ ativo_1: "on", inicio_1: "18:00", fim_1: "08:00" })], "validação"],
  ["configuracoes/actions", "salvarHorarioAtendimento", () => [vazio, fd({ ativo_1: "on", inicio_1: "08:00", fim_1: "20:00", intervalo_1: "on", intervalo_inicio_1: "12:00", intervalo_fim_1: "13:30" })], "ok"],
  ["configuracoes/actions", "salvarHorarioAtendimento", () => [vazio, fd({ ativo_1: "on", inicio_1: "08:00", fim_1: "20:00", intervalo_1: "on", intervalo_inicio_1: "13:30", intervalo_fim_1: "12:00" })], "validação"],
  ["configuracoes/actions", "desconectarGoogle", () => [], "ok"],
  // assinatura (mock)
  ["assinatura/actions", "configurarAssinatura", () => [vazio, fd({ cpf_cnpj: "123", plano: "mensal" })], "validação"],
  ["assinatura/actions", "configurarAssinatura", () => [vazio, fd({ cpf_cnpj: "529.982.247-25", plano: "mensal" })], "ok"],
  ["assinatura/actions", "verificarPagamentoAgora", () => [], "mock"],
  ["assinatura/actions", "simularPagamentoConfirmado", () => [], "ok"],
  ["assinatura/actions", "cancelarAssinatura", () => [], "ok"],
  // destrutivos por último
  [evo, "arquivarEvolucao", () => [A.paciente, A.evolucao, vazio, fd({ motivo: "teste de arquivamento" })], "ok"],
  [fin, "arquivarPagamento", () => [A.pagamento, fd({})], "ok"],
  [fin, "desarquivarPagamento", () => [A.pagamento, fd({})], "ok"],
  [ag, "cancelarConsulta", () => [A.consulta, "esta", fd({})], "ok"],
  [pac, "excluirPaciente", () => [A.paciente, fd({})], "ok"],
  // painel /admin (A é a administradora)
  ["admin/cupons/actions", "criarCupom", () => [vazio, fd({ codigo: `APICHECK${Date.now().toString(36).toUpperCase()}`, dias: "30", limite_usos: "5" })], "ok"],
  ["admin/cupons/actions", "criarCupom", () => [vazio, fd({ codigo: "a", dias: "0" })], "validação"],
  ["dashboard/actions", "signOut", () => [], "ok"],
];

for (const [arq, nome, args, tipo] of casos) {
  const id = actionId(mapa, arq, nome);
  if (!id) { linhas.push({ grupo: "ACTION (A)", nome: `${nome} [${tipo}]`, status: "-", destino: "", ms: 0, ok: false, nota: "id não encontrado no manifest" }); continue; }
  const r = await chamarAction(id, args(), { cookie: cA });
  const esperado = (x) => x.status < 500 && (tipo === "mock" ? /Modo simulado/.test(x.retorno ?? "") : tipo.startsWith("ok") ? !/"error"|fieldErrors|"ok":false/.test(x.retorno ?? "") : /error|fieldErrors/.test(x.retorno ?? ""));
  registrar("ACTION (A)", `${nome} [${tipo}]`, esperado, r);
}

// 5-admin. A outra conta (B) chamando a action do painel direto: nada é criado.
{
  const codigo = `INVASOR${Date.now().toString(36).toUpperCase()}`;
  const id = actionId(mapa, "admin/cupons/actions", "criarCupom");
  const r = await chamarAction(id, [vazio, fd({ codigo, dias: "365" })], { cookie: cookieB });
  const { data: criado } = await admin.from("cupons").select("id").eq("codigo", codigo).maybeSingle();
  r.resumo = criado ? "CRIOU cupom" : r.resumo;
  registrar("ADMIN", "criarCupom pela outra conta (B)", (x) => !criado && /Não encontrado/.test(x.retorno ?? ""), r);

  // B tentando estender o próprio teste pela action do painel.
  const { data: antes } = await admin.from("assinaturas").select("trial_fim").eq("psicologa_id", B.pid).single();
  const idExt = actionId(mapa, "admin/usuarios/actions", "estenderTeste");
  const r2 = await chamarAction(idExt, [B.pid, vazio, fd({ dias: "300", motivo: "eu mesma" })], { cookie: cookieB });
  const { data: depois } = await admin.from("assinaturas").select("trial_fim").eq("psicologa_id", B.pid).single();
  r2.resumo = antes.trial_fim !== depois.trial_fim ? "ESTENDEU o teste" : r2.resumo;
  registrar("ADMIN", "estenderTeste pela outra conta (B)", (x) => antes.trial_fim === depois.trial_fim && /Não encontrado/.test(x.retorno ?? ""), r2);

  // Excluir cupom: B não exclui; A exclui o sem uso; o usado o banco segura.
  const { data: alvo } = await admin.from("cupons").insert({ codigo: `EXCLUIR${Date.now().toString(36).toUpperCase()}`, dias: 5 }).select("id").single();
  // Em dev, a action só fica registrada depois que a página que a usa compila:
  // lê o mapa de novo depois de abrir a página (antes o id saía vazio → 400).
  await req(`/admin/cupons/${alvo.id}`, { cookie: cA });
  const idExc = actionId(idsDasActions(), "admin/cupons/actions", "excluirCupom");
  const r3 = await chamarAction(idExc, [alvo.id, vazio], { cookie: cookieB });
  const { data: aindaLa } = await admin.from("cupons").select("id").eq("id", alvo.id).maybeSingle();
  registrar("ADMIN", "excluirCupom pela outra conta (B)", (x) => Boolean(aindaLa) && /Não encontrado/.test(x.retorno ?? ""), r3);
  const r4 = await chamarAction(idExc, [alvo.id, vazio], { cookie: cA });
  const { data: sumiu } = await admin.from("cupons").select("id").eq("id", alvo.id).maybeSingle();
  registrar("ADMIN", "excluirCupom sem uso (A)", (x) => !sumiu && x.status < 500, r4);
  const { data: usado } = await admin.from("cupom_resgates").select("cupom_id").limit(1).maybeSingle();
  if (usado) {
    const r5 = await chamarAction(idExc, [usado.cupom_id, vazio], { cookie: cA });
    const { data: ficou } = await admin.from("cupons").select("id").eq("id", usado.cupom_id).maybeSingle();
    registrar("ADMIN", "excluirCupom já usado é recusado (A)", (x) => Boolean(ficou) && /já foi usado/.test(x.retorno ?? ""), r5);
  }
}

// 5a. O paciente cadastrado com máscara foi gravado no formato padrão.
{
  const { data: p } = await admin.from("pacientes").select("email, telefone, cpf").eq("psicologa_id", A.pid).eq("nome", "Com Máscara").single();
  const ok = p?.email === "x@y.com" && p?.telefone === "51988887777" && p?.cpf === "52998224725";
  linhas.push({ grupo: "PADRONIZAÇÃO", nome: "paciente com máscara gravado só com dígitos", status: "", destino: "", ms: "", ok, nota: JSON.stringify(p) });
}

// 5b. Webhook de ponta a ponta (modo simulado): pagamento confirmado ativa a
// assinatura configurada acima; reentrega do mesmo evento não reprocessa.
{
  const { data: ass } = await admin.from("assinaturas").select("asaas_subscription_id").eq("psicologa_id", A.pid).single();
  await admin.from("assinaturas").update({ status: "atrasada" }).eq("psicologa_id", A.pid);
  const corpo = JSON.stringify({
    event: "PAYMENT_CONFIRMED",
    payment: { id: `pay_${Date.now()}`, subscription: ass.asaas_subscription_id, status: "CONFIRMED", dueDate: dia(0) },
  });
  const r = await webhook({ "asaas-access-token": WEBHOOK_TOKEN }, corpo);
  const { data: depois } = await admin.from("assinaturas").select("status").eq("psicologa_id", A.pid).single();
  r.resumo = `assinatura: ${depois.status}`;
  registrar("API", "POST webhook confirma pagamento", (x) => x.status === 200 && depois.status === "ativa", r);

  await admin.from("assinaturas").update({ status: "atrasada" }).eq("psicologa_id", A.pid);
  const r2 = await webhook({ "asaas-access-token": WEBHOOK_TOKEN }, corpo);
  const { data: reentrega } = await admin.from("assinaturas").select("status").eq("psicologa_id", A.pid).single();
  r2.resumo = `assinatura: ${reentrega.status}`;
  registrar("API", "POST webhook reentrega (idempotente)", (x) => x.status === 200 && reentrega.status === "atrasada", r2);
}

// 6. Actions de A mirando ids de B (deveriam não afetar B)
const cA2 = await cookieHeader("teste-a@teste.local");
// Importação da B (0045): A não grava sessões nela.
const { data: impB } = await admin.from("importacoes").insert({ psicologa_id: B.pid, origem: "psicomanager" }).select("id").single();
const sessaoImp = { origemId: "x|2021-01-04|10:00", pacienteId: B.paciente, inicio: "2021-01-04T13:00:00.000Z", fim: "2021-01-04T13:50:00.000Z", status: "realizada", futura: false, demanda: "HACK", anotacoesSessao: null, valorConsulta: null, pagamento: null };
const cruzadas = [
  [pac, "atualizarPaciente", () => [B.paciente, vazio, fd({ nome: "HACK", status: "ativo" })]],
  [pac, "salvarAnamnese", () => [B.paciente, vazio, fd({ demanda: "HACK" })]],
  [pac, "excluirPaciente", () => [B.paciente, fd({})]],
  [ag, "atualizarConsulta", () => [B.consulta, vazio, fd({ data: dia(1), hora: "16:00", duracao_min: 50, modalidade: "online", status: "agendada" })]],
  [ag, "cancelarConsulta", () => [B.consulta, "esta", fd({})]],
  [ag, "remarcarConsulta", () => [B.consulta, dia(5), "18:00"]],
  [ag, "excluirConsultaCancelada", () => [B.consulta, "/agenda"]],
  [ag, "trocarModalidade", () => [B.consulta, "presencial", "/agenda", fd({})]],
  [ag, "cancelarConsultaConfirmada", () => [B.consulta, "esta", true, "/agenda"]],
  [ag, "atualizarBloqueio", () => [B.bloqueio, vazio, fd({ data: dia(2), hora_inicio: "12:00", hora_fim: "13:00", motivo: "HACK", online: "on", cancelar_consultas: "on" })]],
  [ag, "excluirBloqueio", () => [B.bloqueio, fd({})]],
  [ag, "salvarAnotacoesSessao", () => [B.consulta, vazio, fd({ anotacoes_sessao: "HACK" })]],
  [ag, "levarAnotacaoParaProxima", () => [B.consulta, vazio, fd({})]],
  [evo, "atualizarEvolucao", () => [B.paciente, B.evolucao, vazio, fd({ data_sessao: dia(-1), demanda: "HACK", procedimentos: "p", resultados: "r", encaminhamentos: "e" })]],
  [evo, "arquivarEvolucao", () => [B.paciente, B.evolucao, vazio, fd({ motivo: "HACK HACK" })]],
  [fin, "marcarComoPago", () => [B.pagamento, vazio, fd({ data_pagamento: dia(0) })]],
  [fin, "arquivarPagamento", () => [B.pagamento, fd({})]],
  [fin, "darBaixaEmLote", () => [B.paciente, [B.pagamento], dia(0), "pix"]],
  [fin, "desfazerBaixaEmLote", () => [[{ id: B.pagamento, forma: "dinheiro" }], dia(0)]],
  [fin, "desfazerBaixa", () => [B.pagamento, "dinheiro", fd({})]],
  [fin, "desarquivarPagamento", () => [B.pagamento, fd({})]],
  [fin, "registrarPagamentoConsulta", () => [B.consulta, dia(0), "pix"]],
  ["lembretes/actions", "marcarLembreteEnviado", () => [B.consulta]],
  [ag, "criarConsulta", () => [vazio, fd({ paciente_id: B.paciente, data: dia(9), hora: "10:00", duracao_min: 50, modalidade: "presencial", recorrencia: "nenhuma", ocorrencias: 1 })]],
  [fin, "criarPagamento", () => [vazio, fd({ paciente_id: B.paciente, valor: "1", situacao: "recebido", data_referencia: dia(0), data_pagamento: dia(0) })]],
  ["configuracoes/importar/actions", "importarSessoes", () => [impB.id, [sessaoImp]]],
];
for (const [arq, nome, args] of cruzadas) {
  const id = actionId(mapa, arq, nome);
  if (!id) continue;
  const r = await chamarAction(id, args(), { cookie: cA2 });
  // Formulários de edição/criação devem avisar; ações de 1 clique só voltam
  // pra lista (clique duplo legítimo também não altera nada).
  const deveAvisar = ["atualizarPaciente", "salvarAnamnese", "atualizarConsulta", "marcarComoPago", "criarConsulta", "criarPagamento", "salvarAnotacoesSessao", "levarAnotacaoParaProxima", "importarSessoes", "registrarPagamentoConsulta", "remarcarConsulta", "excluirConsultaCancelada", "cancelarConsultaConfirmada"].includes(nome);
  registrar("ACTION A→B", nome, (x) => x.status < 500 && (!deveAvisar || /inválido|não encontrad/.test(x.retorno ?? "")), r);
}

// 7. Mensagem de erro de policy: só culpa a assinatura quando a trava é a causa.
{
  const { data: pacNovo } = await admin.from("pacientes").insert({ psicologa_id: A.pid, nome: "Paciente msg" }).select("id").single();
  const { data: evoNova } = await admin.from("evolucoes").insert({
    psicologa_id: A.pid, paciente_id: pacNovo.id, data_sessao: dia(0),
    demanda: "d", procedimentos: "p", resultados: "r", encaminhamentos: "e",
  }).select("id").single();
  const idEvo = actionId(mapa, evo, "atualizarEvolucao");
  const r = await chamarAction(idEvo, [pacNovo.id, evoNova.id, vazio, fd({
    data_sessao: dia(0), consulta_id: B.consulta, demanda: "d", procedimentos: "p", resultados: "r", encaminhamentos: "e",
  })], { cookie: cA2 });
  registrar("MSG ERRO", "evolução de A com consulta de B", (x) => /não tem permissão/.test(x.retorno ?? ""), r);

  // Trava ligada + trial vencido: escrita bloqueada com a mensagem da assinatura.
  await admin.from("app_config").update({ assinatura_enforcement_ativo: true }).eq("id", 1);
  await admin.from("assinaturas").update({ status: "trial", trial_fim: dia(-1) }).eq("psicologa_id", A.pid);
  try {
    const r2 = await chamarAction(actionId(mapa, pac, "criarPaciente"), [vazio, fd({ nome: "Bloqueado", status: "ativo" })], { cookie: cA2 });
    registrar("MSG ERRO", "trava de assinatura ligada, trial vencido", (x) => /somente leitura/.test(x.retorno ?? ""), r2);
  } finally {
    await admin.from("app_config").update({ assinatura_enforcement_ativo: false }).eq("id", 1);
  }
}

// Estado final de B: nada pode ter mudado
const { data: pB } = await admin.from("pacientes").select("nome, deleted_at").eq("id", B.paciente).single();
const { data: anB } = await admin.from("anamneses").select("id").eq("paciente_id", B.paciente);
const { data: cB } = await admin.from("consultas").select("inicio, status, deleted_at").eq("id", B.consulta).single();
const { data: bB } = await admin.from("bloqueios").select("id, motivo, online").eq("id", B.bloqueio);
const { data: eB } = await admin.from("evolucoes").select("demanda, deleted_at").eq("id", B.evolucao).single();
const { data: gB } = await admin.from("pagamentos").select("status, deleted_at, data_pagamento, forma_pagamento").eq("id", B.pagamento).single();
const { data: lB } = await admin.from("lembretes").select("psicologa_id").eq("consulta_id", B.consulta);
const { data: refsCruzadas } = await admin.from("consultas").select("id").eq("psicologa_id", A.pid).eq("paciente_id", B.paciente);
const { data: pagCruzados } = await admin.from("pagamentos").select("id").eq("psicologa_id", A.pid).eq("paciente_id", B.paciente);
const integridade = [
  ["paciente B intacto", pB.nome === "Paciente de Psico B" && !pB.deleted_at],
  ["anamnese de A no paciente de B", (anB ?? []).length === 0],
  ["consulta B intacta", cB.status === "agendada" && !cB.deleted_at && new Date(cB.inicio).getTime() === new Date(slot(dia(1), "15:00").inicio).getTime()],
  ["bloqueio B intacto", (bB ?? []).length === 1 && bB[0].motivo === "Almoço" && bB[0].online === false],
  ["evolução B intacta", eB.demanda === "d" && !eB.deleted_at],
  ["pagamento B intacto", gB.status === "pendente" && !gB.deleted_at && gB.data_pagamento === null && gB.forma_pagamento === null],
  ["lembrete na consulta B por A", (lB ?? []).length === 0],
  ["consulta de A com paciente de B", (refsCruzadas ?? []).length === 0],
  ["pagamento de A com paciente de B", (pagCruzados ?? []).length === 0],
];
for (const [nome, ok] of integridade) linhas.push({ grupo: "INTEGRIDADE B", nome, status: "", destino: "", ms: "", ok, nota: "" });

// ---------- saída ----------
writeFileSync(".api-check.json", JSON.stringify(linhas, null, 2));
let grupo = "";
for (const l of linhas) {
  if (l.grupo !== grupo) { grupo = l.grupo; console.log(`\n## ${grupo}`); }
  console.log(`${l.ok ? "OK  " : "FAIL"} ${String(l.status).padEnd(4)} ${String(l.ms).padStart(5)}ms  ${l.nome.padEnd(48)} ${l.destino.padEnd(28)} ${String(l.nota).slice(0, 110)}`);
}
const falhas = linhas.filter((l) => !l.ok).length;
console.log(`\n${linhas.length - falhas}/${linhas.length} ok`);
process.exit(0);
