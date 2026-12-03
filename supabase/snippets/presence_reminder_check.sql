-- Conferência do Lembrete de Presença, depois de cada deploy e quando alguém reclamar.
-- Não recalcula a regra: só mostra se o cron roda e o que saiu.

-- 1. As 20 últimas execuções do cron.
select d.start_time, d.end_time, d.status, d.return_message
from cron.job_run_details d
join cron.job j on j.jobid = d.jobid
where j.jobname = 'send-presence-reminders'
order by d.start_time desc
limit 20;

-- 2. Lembretes das últimas 48h, um por Evento e envio (sem autor: os do cron, não as cobranças).
select n.event_id, n.racha_name, n.created_at as sent_at, count(*) as recipients
from public.notification n
where n.kind = 'presence_reminder'
  and n.actor_name is null
  and n.created_at > now() - interval '48 hours'
group by n.event_id, n.racha_name, n.created_at
order by sent_at desc;
