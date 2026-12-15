-- Rappels de départ : appelle le site toutes les 10 minutes, application ouverte ou non.
-- À exécuter une fois après la mise en ligne, en remplaçant les deux valeurs.
-- CRON_SECRET doit être identique à la variable Vercel du même nom. Ne pas enregistrer la vraie valeur ici.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;
DELETE FROM vault.secrets WHERE name IN ('vip_cron_secret', 'vip_app_url');
SELECT vault.create_secret('<CRON_SECRET>', 'vip_cron_secret');
SELECT vault.create_secret('<APP_URL>', 'vip_app_url');

-- Recréer une tâche du même nom la remplace
SELECT cron.schedule('vip-rappels-depart', '*/10 * * * *', $$
    SELECT net.http_post(
        url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'vip_app_url') || '/api/cron/reminders',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization',
            'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'vip_cron_secret')),
        body := '{}'::jsonb,
        timeout_milliseconds := 60000)
$$);
