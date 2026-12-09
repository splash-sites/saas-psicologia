-- Intervalo no horário de atendimento (decisão do usuário em 2026-12-09).
--
-- Um intervalo opcional por dia, como o almoço: segunda das 08:00 às 12:00
-- e das 13:30 às 20:00 vira inicio 08:00, intervalo 12:00–13:30, fim 20:00.
-- As duas colunas nulas = sem intervalo (todas as linhas que já existiam).
-- Mesmo papel do resto da tabela: só orienta a prévia de horários livres e o
-- aviso "fora do horário"; não impede marcar consulta.
--
-- RLS: as policies de 0044 valem para a linha inteira; nada a mudar.

alter table public.horarios_atendimento
  add column if not exists intervalo_inicio time,
  add column if not exists intervalo_fim time;

alter table public.horarios_atendimento
  drop constraint if exists horarios_atendimento_intervalo_valido;
alter table public.horarios_atendimento
  add constraint horarios_atendimento_intervalo_valido check (
    (intervalo_inicio is null and intervalo_fim is null)
    or (
      intervalo_inicio is not null and intervalo_fim is not null
      and inicio < intervalo_inicio
      and intervalo_inicio < intervalo_fim
      and intervalo_fim < fim
    )
  );
