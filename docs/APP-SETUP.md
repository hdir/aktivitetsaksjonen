# Kildekode og oppsett for Aktivitetsaksjonen

## Kildekode

Appens kildekode ligger under `src/`:

* `src/frontend/` inneholder den statiske GitHub Pages-appen.
* `src/supabase/migrations/` inneholder databasemigreringen, tabeller, RLS-policyer og RPC-er.
* `src/supabase/functions/` inneholder OAuth, TCX-import og OpenAthlete-synkronisering.
* `src/supabase/cron.sql` setter opp timeplanlagt synkronisering i Supabase Cron.

`docs/` inneholder dokumentasjon, arkitekturdiagrammer og den opprinnelige onboarding-demoen. GitHub Actions-workflowen `.github/workflows/pages.yml` publiserer frontend som nettstedets startside og dokumentasjon/demo under `/docs/`.

## Før publisering

1. Opprett et Supabase-prosjekt i EU-regionen.
2. Kjør migreringen med Supabase CLI fra repo-roten:

   ```sh
   supabase --workdir src/supabase link --project-ref <project-ref>
   supabase --workdir src/supabase db push
   ```

3. Sett kampanjens datoer i Supabase SQL Editor:

   ```sql
   update public.campaign_settings
   set start_date = '<YYYY-MM-DD>', end_date = '<YYYY-MM-DD>'
   where id = true;
   ```

4. Konfigurer Magic Link-redirect i Supabase Auth til GitHub Pages-adressen, inkludert URL for lokal testing.
5. Legg Supabase-prosjektets URL og anon/public key i `src/frontend/config.js`. Disse to verdiene er offentlige klientverdier, ikke hemmeligheter. Ikke legg inn service-role-nøkkel, OpenAthlete-token eller OAuth client secret i frontend.
6. Konfigurer Edge Function secrets. Supabase URL, anon key og service-role key kan settes som prosjektsecrets ved behov; Supabase Edge Functions tilbyr også prosjektverdier i runtime.

   ```sh
   supabase --workdir src/supabase secrets set APP_ORIGIN=<GitHub-Pages-origin> APP_URL=<GitHub-Pages-URL> \
     OPENATHLETE_API_BASE_URL=https://api.openathlete.org \
     OPENATHLETE_AUTHORIZE_URL=<bekreftet-autorisasjonsadresse> \
     OPENATHLETE_TOKEN_URL=<bekreftet-tokenadresse> \
     OPENATHLETE_CLIENT_ID=<client-id> \
     OPENATHLETE_CLIENT_SECRET=<client-secret> \
     OPENATHLETE_REDIRECT_URI=https://<project-ref>.supabase.co/functions/v1/oauth-callback \
     OPENATHLETE_COACH_TOKEN=<coach-access-token> \
     OPENATHLETE_COACH_REFRESH_TOKEN=<coach-refresh-token> \
     SYNC_SECRET=<lang-tilfeldig-hemmelig-verdi>
   ```

7. Deploy funksjonene:

   ```sh
   supabase --workdir src/supabase functions deploy oauth-start
   supabase --workdir src/supabase functions deploy oauth-callback
   supabase --workdir src/supabase functions deploy upload-tcx
   supabase --workdir src/supabase functions deploy sync-openathlete
   ```

8. Opprett Vault secrets `supabase_url`, `service_role_key` og `openathlete_sync_key` i Supabase. Kjør deretter `src/supabase/cron.sql` i SQL Editor. Cron-funksjonen bruker `x-sync-secret` i tillegg til service-role-headeren.
9. Sett GitHub-repoets Pages source til **GitHub Actions**. Workflowen publiserer `src/frontend/` som nettstedet og dokumentasjonsfilene fra `docs/` under `/docs/`.

## OpenAthlete-integrasjon som må avklares

Integrasjonen bruker OpenAthlete API-et for `POST /activity-import/tcx`, `POST /auth/refresh-token` og `GET /coach/dashboard`. Synken matcher deltakere på e-post, og Coach Dashboard må returnere deltakernes e-postadresser. Coach Dashboard-svaret dokumenterer varighet, distanse og antall fullførte økter, men ikke høydemeter. Høydemeter fra manuelle økter lagres derfor separat; høydemeter fra klokkesynkroniserte økter blir ikke tilgjengelig før API-et tilbyr den metrikken.

OAuth-authorization- og token-URL-ene er med vilje ikke hardkodet. OpenAthlete sin publiserte API-beskrivelse må bekreftes mot kontoen og OAuth-appen som skal brukes: authorization-code grant og token-responsen som funksjonen forventer (`accessToken`, `refreshToken`, valgfritt `expiresIn`/`expires_in`) må være støttet. Hvis dette ikke tilbys av OpenAthlete, kan ikke deltakerkobling og manuell import aktiveres med denne OAuth-flyten; ikke publiser som en ferdig produksjonsintegrasjon før dette er avklart.

For hvert team er det maksimalt seks påmeldte deltakere. Resultatlisten viser summer på lagnivå, ikke deltakernavn eller individuelle aktivitetshistorikker. Bruk bare data og samtykketekst som er godkjent for den aktuelle kampanjen.
