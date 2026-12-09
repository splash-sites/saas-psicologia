"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useValidacao } from "@/lib/form/validacao";
import { ErroCampo } from "@/components/ErroCampo";
import { TEMPLATE_PADRAO, VARIAVEIS_TEMPLATE, renderizarLembrete } from "@/lib/lembretes/template";
import { MENSAGEM_ANIVERSARIO_PADRAO, mensagemAniversario } from "@/lib/aniversario";
import { LIMITES } from "@/lib/limites";
import type { FormState } from "./actions";
import { useLinkAtendimento } from "./LinkAtendimentoContext";
import { BOTAO_PRIMARIO, CAMPO, ROTULO, TEXTO, TITULO_CARTAO } from "./estilos";

type Acao = (state: FormState, formData: FormData) => Promise<FormState>;

type Props = {
  /** As duas actions de antes, sem mudança: o botão único chama as duas. */
  salvarLembrete: Acao;
  salvarAniversario: Acao;
  lembrete: { antecedencia_horas: number; mensagem_template: string | null };
  aniversario: string | null;
  /** Agenda conectada: cada consulta online tem o próprio link do Meet. */
  meetAutomatico: boolean;
};

/**
 * "Quando lembrar": só apresentação. O valor gravado continua sendo o número
 * de horas (1 a 168); fora da lista, abre em "Outro" com o número.
 */
export const OPCOES_ANTECEDENCIA = [
  { horas: 2, rotulo: "2 horas antes" },
  { horas: 12, rotulo: "12 horas antes" },
  { horas: 24, rotulo: "No dia anterior (24 horas)" },
  { horas: 48, rotulo: "2 dias antes" },
  { horas: 72, rotulo: "3 dias antes" },
] as const;

const CARTAO_MSG = "flex scroll-mt-20 flex-col gap-3.5 rounded-2xl border border-[#DFEBE7] bg-white px-4 py-[18px] sm:p-[22px]";

function Balao({ children, aviso }: { children: React.ReactNode; aviso?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-xl bg-[#EAF1EE] p-3.5">
      <span className="text-xs font-semibold text-[#3D524D]">Como o paciente recebe</span>
      <p className="max-w-[94%] self-end rounded-[12px_12px_2px_12px] bg-[#D9F2E6] px-3 py-2.5 text-sm leading-[1.45] break-words whitespace-pre-wrap">
        {children}
      </p>
      {aviso}
    </div>
  );
}

export function MensagensForm({ salvarLembrete, salvarAniversario, lembrete, aniversario, meetAutomatico }: Props) {
  const ctx = useLinkAtendimento();
  const [pending, startTransition] = useTransition();
  const [res, setRes] = useState<{ lembrete: FormState; aniversario: FormState } | null>(null);
  const { erros, formProps } = useValidacao();

  const naLista = OPCOES_ANTECEDENCIA.some((o) => o.horas === lembrete.antecedencia_horas);
  const [escolha, setEscolha] = useState(naLista ? String(lembrete.antecedencia_horas) : "outro");
  const [template, setTemplate] = useState(lembrete.mensagem_template ?? "");
  const [textoAniv, setTextoAniv] = useState(aniversario ?? "");

  // Com a Agenda conectada, a prévia mostra um exemplo de link do Meet (cada
  // consulta ganha o seu). Sem ela, usa o link digitado em "Atendimento
  // online", mesmo antes de salvar.
  const linkDigitado = ctx?.link.trim() ?? "";
  const linkPrevia = meetAutomatico ? "https://meet.google.com/abc-defg-hij" : linkDigitado || null;
  const exemplo = renderizarLembrete(template, {
    nome: "Maria Souza",
    data: "15/09",
    hora: "14:00",
    modalidade: "online",
    link: linkPrevia,
  });

  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const tudo = new FormData(e.currentTarget);
    const fdLembrete = new FormData();
    fdLembrete.set("antecedencia_horas", String(tudo.get("antecedencia_horas") ?? ""));
    fdLembrete.set("mensagem_template", String(tudo.get("mensagem_template") ?? ""));
    if (ctx?.convite) fdLembrete.set("convite_google", "on");
    const fdAniv = new FormData();
    fdAniv.set("mensagem_aniversario", String(tudo.get("mensagem_aniversario") ?? ""));
    startTransition(async () => {
      const [l, a] = await Promise.all([salvarLembrete({}, fdLembrete), salvarAniversario({}, fdAniv)]);
      setRes({ lembrete: l, aniversario: a });
    });
  };

  const feL = res?.lembrete.fieldErrors ?? {};
  const feA = res?.aniversario.fieldErrors ?? {};
  const erroGeral = [res?.lembrete.error, res?.aniversario.error].filter(Boolean);
  const salvou = res && res.lembrete.ok && res.aniversario.ok;

  return (
    <form {...formProps} onSubmit={enviar} className="flex flex-col gap-3.5">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] gap-3.5">
        <article id="lembrete" className={CARTAO_MSG}>
          <h3 className={TITULO_CARTAO}>Lembrete de consulta</h3>
          <label className={ROTULO}>
            Quando lembrar
            <select value={escolha} onChange={(e) => setEscolha(e.target.value)} className={`${CAMPO} font-normal`}>
              {OPCOES_ANTECEDENCIA.map((o) => (
                <option key={o.horas} value={String(o.horas)}>
                  {o.rotulo}
                </option>
              ))}
              <option value="outro">Outro</option>
            </select>
          </label>
          {escolha === "outro" ? (
            <label className={ROTULO}>
              Quantas horas antes (1 a 168)
              <input
                name="antecedencia_horas"
                type="number"
                required
                min={LIMITES.lembrete.antecedenciaMin}
                max={LIMITES.lembrete.antecedenciaMax}
                data-faixa="Escolha de 1 a 168 horas (até 7 dias antes da consulta)."
                defaultValue={naLista ? "" : lembrete.antecedencia_horas}
                className={`${CAMPO} w-32 font-normal`}
              />
              <ErroCampo nome="antecedencia_horas" cliente={erros} servidor={feL.antecedencia_horas} />
            </label>
          ) : (
            <>
              <input type="hidden" name="antecedencia_horas" value={escolha} />
              {feL.antecedencia_horas && <p className="text-xs text-red-600">{feL.antecedencia_horas[0]}</p>}
            </>
          )}

          <label className={ROTULO}>
            Mensagem
            <textarea
              name="mensagem_template"
              maxLength={LIMITES.lembrete.mensagem}
              rows={4}
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
              placeholder={TEMPLATE_PADRAO}
              className={`${CAMPO} rounded-xl px-3.5 py-3 font-normal leading-normal`}
            />
            <ErroCampo nome="mensagem_template" cliente={erros} servidor={feL.mensagem_template} />
          </label>
          <span className="text-[13px] text-[#4A5F5A]">Use {VARIAVEIS_TEMPLATE.map((v) => v.nome).join(" ")}</span>
          <Balao
            aviso={
              !linkPrevia && (
                <span className="text-xs text-amber-800">
                  Sem link de atendimento online cadastrado: o lembrete de consultas online sai sem link.
                </span>
              )
            }
          >
            {exemplo}
          </Balao>
        </article>

        <article id="aniversario" className={CARTAO_MSG}>
          <h3 className={TITULO_CARTAO}>Mensagem de aniversário</h3>
          <p className={TEXTO}>
            No dia, o painel e a agenda mostram quem faz aniversário, com o botão do WhatsApp. Precisa da data de
            nascimento no cadastro.
          </p>
          <label className={ROTULO}>
            Mensagem
            <textarea
              name="mensagem_aniversario"
              rows={3}
              maxLength={LIMITES.aniversario.mensagem}
              value={textoAniv}
              onChange={(e) => setTextoAniv(e.target.value)}
              placeholder={MENSAGEM_ANIVERSARIO_PADRAO}
              className={`${CAMPO} rounded-xl px-3.5 py-3 font-normal leading-normal`}
            />
            <ErroCampo nome="mensagem_aniversario" cliente={erros} servidor={feA.mensagem_aniversario} />
          </label>
          <span className="text-[13px] text-[#4A5F5A]">Use {"{nome}"} para o primeiro nome.</span>
          <div className="mt-auto">
            <Balao>{mensagemAniversario(textoAniv, "Maria Silva")}</Balao>
          </div>
        </article>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
        <span aria-live="polite" className="flex flex-col gap-2 sm:mr-auto">
          {!pending && erroGeral.map((m) => <span key={m} className="alert alert-error block">{m}</span>)}
          {!pending && salvou && <span className="alert alert-success block">Mensagens salvas.</span>}
        </span>
        <button type="submit" disabled={pending} className={`${BOTAO_PRIMARIO} w-full sm:w-auto`}>
          {pending ? "Salvando..." : "Salvar mensagens"}
        </button>
      </div>
    </form>
  );
}
