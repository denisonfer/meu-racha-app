-- Evento já encerrado é história: a isenção do goleiro vale daqui para frente (D5), então ele
-- mantém a regra de antes (goleiro paga). Cancelar Evento apaga a linha, então só existe
-- `finished`. Evento aberto e os novos ficam com "Goleiro paga" desligada.
update public.event
set goalkeeper_pays = true
where status = 'finished' and not goalkeeper_pays;
