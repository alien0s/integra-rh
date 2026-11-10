-- 048_ferias_agendadas_legado.sql
-- Sincronização automática das férias já AGENDADAS na folha do APS (pagamento
-- previsto, dbo.TEMP_Payment, id_type_payment 98628) — ver
-- sincronizarFeriasAgendadaLegado() em lib/ferias.ts. `legado_pagamento_id`
-- guarda o id_payment (PK real de dbo.TEMP_Payment no legado) só nas linhas
-- criadas por essa sincronização — NULL em toda solicitação normal ou
-- registro manual feito por um humano. Serve de chave de deduplicação (evita
-- reimportar o mesmo pagamento a cada login, e permite atualizar a linha se a
-- folha mudar a previsão antes da data chegar) e de marcador de origem.
--
-- Separado de legado_evento_id (026_ferias_sincronizacao_legado.sql): aquele
-- é o eSocial (evento já transmitido, só depois de a férias ENCERRAR); este é
-- a folha de pagamento (previsão, pode ser ANTES de a férias acontecer).
ALTER TABLE ferias_solicitacoes
  ADD COLUMN legado_pagamento_id INTEGER UNIQUE;

COMMENT ON COLUMN ferias_solicitacoes.legado_pagamento_id IS
  'id_payment do pagamento de férias previsto no APS (dbo.TEMP_Payment, legado) quando a linha veio da sincronização automática de férias AGENDADAS (ver sincronizarFeriasAgendadaLegado em lib/ferias.ts). NULL em solicitações normais, registros manuais, ou importadas do eSocial (ver legado_evento_id).';
