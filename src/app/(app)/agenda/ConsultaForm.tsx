"use client";

import { useActionState, useRef, useState } from "react";
import { enviarSemLimpar } from "@/lib/form/enviarSemLimpar";
import { useValidacao } from "@/lib/form/validacao";
import { ErroCampo } from "@/components/ErroCampo";
import Link from "next/link";
import {
  MODALIDADES,
  MODALIDADE_LABEL,
  RECORRENCIAS,
  RECORRENCIA_LABEL,
} from "@/lib/agenda/types";
import { PacienteSelect } from "@/components/PacienteSelect";
import { CampoValorConsulta } from "./CampoValorConsulta";
import { valorParaCampo } from "@/lib/dinheiro";
import type { FormState } from "./actions";
import { LIMITES } from "@/lib/limites";
import { brWallTimeToDate, dataChaveBR, dataUtil, gerarOcorrencias, hojeBR } from "@/lib/agenda/datas";
import { avisoFeriados, feriadosDasSessoes, type PreferenciaFeriados } from "@/lib/feriados";
import type { Recorrencia } from "@/lib/agenda/types";
import { AvisoFeriado } from "./AvisoFeriado";
import { PreviaSemana } from "./PreviaSemana";

type Props = {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  pacientes: { id: string; nome: string; valor_sessao: number | null }[];
  /** Vindos do clique num horário vazio da agenda. */
  dataPadrao?: string;
  horaPadrao?: string;
  /** Estado e "mostrar feriados" da psicóloga (0038). */
  feriados?: PreferenciaFeriados;
};

/** Datas (AAAA-MM-DD) das sessões que o formulário vai criar. */
function datasDoFormulario(form: HTMLFormElement): string[] {
  const fd = new FormData(form);
  const data = String(fd.get("data") ?? "");
  if (!dataUtil(data)) return [];
  const hora = /^\d{2}:\d{2}$/.test(String(fd.get("hora") ?? "")) ? String(fd.get("hora")) : "12:00";
  const recorrencia = String(fd.get("recorrencia") ?? "nenhuma") as Recorrencia;
  const n = Math.min(Math.max(Number(fd.get("ocorrencias")) || 1, 1), LIMITES.consulta.ocorrenciasMax);
  const inicio = brWallTimeToDate(data, hora);
  if (Number.isNaN(inicio.getTime())) return [];
  return gerarOcorrencias(inicio, 50, recorrencia, n).map((s) => dataChaveBR(s.inicio.toISOString()));
}


export function ConsultaForm({ action, pacientes, dataPadrao, horaPadrao, feriados }: Props) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    action,
    {},
  );
  const [recorrente, setRecorrente] = useState(false);
  // Preenchido com o valor da sessão do paciente escolhido; editável.
  const [valor, setValor] = useState("");
  const fe = state.fieldErrors ?? {};
  const { erros, formProps } = useValidacao();
  // Datas das sessões, para o aviso de feriado (só informa; deixa marcar).
  const [datas, setDatas] = useState<string[]>(dataPadrao ? [dataPadrao] : []);
  const aviso = avisoFeriados(feriadosDasSessoes(datas, feriados), datas.length);
  // Data e hora escolhidas, para a prévia da semana (e para ela preencher).
  const [dataSel, setDataSel] = useState(dataPadrao ?? "");
  const [horaSel, setHoraSel] = useState(horaPadrao ?? "");
  // Duração, para os horários livres da prévia caberem a consulta inteira.
  const [duracaoSel, setDuracaoSel] = useState(50);
  const dataRef = useRef<HTMLInputElement>(null);
  const horaRef = useRef<HTMLInputElement>(null);

  return (
    <form
      {...formProps}
      onChange={(e) => {
        formProps.onChange(e);
        setDatas(datasDoFormulario(e.currentTarget));
        setDataSel(dataRef.current?.value ?? "");
        setHoraSel(horaRef.current?.value ?? "");
        setDuracaoSel(Number(new FormData(e.currentTarget).get("duracao_min")));
      }}
      onSubmit={enviarSemLimpar(formAction)}
      className="flex flex-col gap-4"
    >
      {state.error && (
        <p className="alert alert-error">
          {state.error}
        </p>
      )}

      <div>
        <PacienteSelect
          pacientes={pacientes}
          onChange={(id) => {
            const p = pacientes.find((x) => x.id === id);
            setValor(valorParaCampo(p?.valor_sessao));
          }}
        />
        <ErroCampo nome="paciente_id" cliente={erros} servidor={fe.paciente_id} />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm">
          Data *
          <input
            ref={dataRef}
            name="data"
            type="date"
            defaultValue={dataPadrao}
            required
            className="input"
          />
          <ErroCampo nome="data" cliente={erros} servidor={fe.data} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Hora *
          <input
            ref={horaRef}
            name="hora"
            type="time"
            defaultValue={horaPadrao}
            required
            className="input"
          />
          <ErroCampo nome="hora" cliente={erros} servidor={fe.hora} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Duração (min) *
          <input
            name="duracao_min"
            type="number"
            defaultValue={50}
            min={LIMITES.consulta.duracaoMin}
            max={LIMITES.consulta.duracaoMax}
            step={5}
            data-faixa="A duração vai de 15 a 480 minutos (8 horas)."
            data-passo="Use múltiplos de 5 minutos (ex.: 45, 50, 60)."
            required
            data-obrigatorio="Informe a duração."
            className="input"
          />
          <ErroCampo nome="duracao_min" cliente={erros} servidor={fe.duracao_min} />
        </label>
      </div>

      {/* Prévia da semana: fechada; abre com um clique (decisão do usuário). */}
      <PreviaSemana
        data={dataUtil(dataSel) ? dataSel : hojeBR()}
        hora={horaSel}
        duracao={duracaoSel}
        abertoInicial={false}
        onEscolher={(d, h) => {
          if (dataRef.current) dataRef.current.value = d;
          if (horaRef.current) horaRef.current.value = h;
          setDataSel(d);
          setHoraSel(h);
          const form = dataRef.current?.form;
          if (form) setDatas(datasDoFormulario(form));
          horaRef.current?.focus();
        }}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          Modalidade *
          <select name="modalidade" required className="input">
            {MODALIDADES.map((m) => (
              <option key={m} value={m}>
                {MODALIDADE_LABEL[m]}
              </option>
            ))}
          </select>
          <ErroCampo nome="modalidade" cliente={erros} servidor={fe.modalidade} />
        </label>
        <CampoValorConsulta valor={valor} onChange={setValor} erros={erros} servidor={fe.valor} />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          Recorrência
          <select
            name="recorrencia"
            defaultValue="nenhuma"
            onChange={(e) => setRecorrente(e.target.value !== "nenhuma")}
            className="input"
          >
            {RECORRENCIAS.map((r) => (
              <option key={r} value={r}>
                {RECORRENCIA_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        {recorrente && (
          <label className="flex flex-col gap-1 text-sm">
            Nº de ocorrências
            <input
              name="ocorrencias"
              type="number"
              defaultValue={4}
              min={2}
              max={LIMITES.consulta.ocorrenciasMax}
              data-faixa="Escolha de 2 a 52 ocorrências (até 1 ano de consultas semanais)."
              className="input"
            />
            <ErroCampo nome="ocorrencias" cliente={erros} servidor={fe.ocorrencias} />
          </label>
        )}
      </div>

      <label className="flex flex-col gap-1 text-sm">
        Observações
        <textarea
          name="observacoes"
          maxLength={LIMITES.consulta.observacoes}
          rows={2}
          placeholder="Ex.: trazer o laudo, primeira sessão, sala 2"
          aria-describedby="obs-dica"
          className="input"
        />
        <span id="obs-dica" className="text-xs text-slate-500">
          Aparece no card da consulta na agenda. Em sessões recorrentes, vale para todas.
        </span>
      </label>

      <AvisoFeriado texto={aviso} />

      <div className="flex gap-3">
        <button
          type="submit"
          disabled={pending}
          className="btn btn-primary"
        >
          {pending ? "Agendando..." : "Agendar"}
        </button>
        <Link
          href="/agenda"
          className="btn btn-outline"
        >
          Cancelar
        </Link>
      </div>
    </form>
  );
}
