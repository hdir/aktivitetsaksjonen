-- Run this SQL from the Supabase project rooted at src/supabase.
-- Configure the three Vault secrets before scheduling this job:
--   supabase_url          e.g. https://<project-ref>.supabase.co
--   service_role_key      Supabase service-role key
--   openathlete_sync_key  A random value also configured as SYNC_SECRET
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'sync-openathlete-hourly',
  '0 * * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'supabase_url')
             || '/functions/v1/sync-openathlete',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' ||
          (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'),
        'x-sync-secret',
          (select decrypted_secret from vault.decrypted_secrets where name = 'openathlete_sync_key')
      ),
      body := '{}'::jsonb
    );
  $job$
);
