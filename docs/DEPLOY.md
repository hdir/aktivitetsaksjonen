# Deploy av Aktivitetsaksjonen

Denne instruksjonen er for administratoren som publiserer et nytt eller oppdatert bygg. Løsningen har to deler som deployes hver for seg:

| Del | Innhold | Hvordan den deployes |
| --- | --- | --- |
| Backend | Databasemigreringer (`src/supabase/migrations/`) og Edge Functions (`src/supabase/functions/`) | Manuelt med workflowen **Deploy Aktivitetsaksjonen backend to Supabase** (`.github/workflows/deploy-backend.yml`) |
| Frontend og dokumentasjon | `src/frontend/` og `docs/` | Automatisk med `.github/workflows/pages.yml` ved push til `main` |

**Hovedregel:** backend deployes først og frontend sist. Frontend publiseres automatisk når endringer kommer inn på `main`, så kjør backend-workflowen fra PR-grenen før pull requesten merges. Da finnes nye databasefunksjoner allerede når den nye frontenden går live. Migreringene er skrevet slik at den gamle frontenden fortsatt fungerer mens den nye backenden er på plass.

## Engangsoppsett (første deploy)

Gjør stegene i denne rekkefølgen.

1. **Supabase-prosjekt.** Opprett et prosjekt i EU-regionen. Noter project ref (delen før `.supabase.co`) og databasepassordet.
2. **GitHub-miljø.** Opprett environment `production` under *Settings → Environments* og legg gjerne inn påkrevd godkjenner. Legg inn:
   * secret `SUPABASE_ACCESS_TOKEN`: personlig access token fra Supabase (*Account → Access Tokens*)
   * secret `SUPABASE_DB_PASSWORD`: databasepassordet
   * variable `SUPABASE_PROJECT_REF`: project ref
3. **Edge Function-secrets.** Settes én gang fra egen maskin med Supabase CLI (eller i Supabase Dashboard under *Edge Functions → Secrets*). Kjør fra repo-roten:

   ```sh
   supabase --workdir src link --project-ref <project-ref>
   supabase --workdir src secrets set APP_ORIGIN=https://<org>.github.io APP_URL=https://<org>.github.io/aktivitetsaksjonen/ \
     OPENATHLETE_API_BASE_URL=https://api.openathlete.org \
     OPENATHLETE_AUTHORIZE_URL=<bekreftet-autorisasjonsadresse> \
     OPENATHLETE_TOKEN_URL=<bekreftet-tokenadresse> \
     OPENATHLETE_CLIENT_ID=<client-id> \
     OPENATHLETE_CLIENT_SECRET=<client-secret> \
     OPENATHLETE_REDIRECT_URI=https://<project-ref>.supabase.co/functions/v1/oauth-callback \
     OPENATHLETE_COACH_TOKEN=<coach-access-token> \
     OPENATHLETE_COACH_REFRESH_TOKEN=<coach-refresh-token> \
     SYNC_SECRET=<lang-tilfeldig-verdi>
   ```

   `--workdir` skal peke på mappen *over* `supabase/`, altså `src`.
4. **Backend.** Kjør workflowen *Deploy Aktivitetsaksjonen backend to Supabase* (Actions → Run workflow) med begge avkrysningene på. Den kobler prosjektet, viser og kjører migreringene og deployer alle Edge Functions.
5. **Auth.** I Supabase Dashboard under *Authentication → URL Configuration*: sett *Site URL* til GitHub Pages-adressen og legg den (og eventuelt `http://localhost:<port>/` for lokal test) inn som *Redirect URL*. Slå på e-post (Magic Link) som innloggingsmetode. Bytt gjerne til egen SMTP-avsender, for eksempel `aktivitetsaksjonen@helsedir.no`, så innloggingslenkene ikke havner i søppelpost.
6. **Cron.** Opprett Vault-secrets `supabase_url`, `service_role_key` og `openathlete_sync_key` (samme verdi som `SYNC_SECRET`) under *Project Settings → Vault*. Kjør deretter `src/supabase/cron.sql` i SQL Editor. Jobben kaller synken hver time, men synken gjør ingenting før startdatoen og stopper selv når etterregistreringen er over.
7. **Første administrator.** Kjør i SQL Editor (e-posten må være den samme som administratoren logger inn med):

   ```sql
   insert into public.campaign_admins (email) values ('fornavn.etternavn@helsedir.no');
   ```

   Flere administratorer legges til på samme måte, og fjernes med `delete from public.campaign_admins where email = '...'`.
8. **Frontend-konfigurasjon.** Legg Supabase-URL og anon/public key, og eventuelt klubbens invitasjonslenke, inn i `src/frontend/config.js`. Dette er offentlige verdier. Service-role-nøkkel, OpenAthlete-token og client secret skal aldri inn i frontend.
9. **Pages.** Sett *Settings → Pages → Source* til **GitHub Actions** (ikke *Deploy from a branch*). Ellers publiserer GitHub i tillegg sin egen bygging av repoet ved hver push, og den som blir ferdig sist, vinner. Merge til `main`; `pages.yml` publiserer appen, dokumentasjonen og demoen.
10. **Aksjonsinnstillinger.** Logg inn i appen som administrator og sett navn, datoer, lagstørrelse, poengtak og kontaktadresse i administratorpanelet. Se [AKSJONSPERIODE.md](AKSJONSPERIODE.md).
11. **Verifisering.** Se avsnittet under.

## Oppdatering (nytt bygg)

1. Lag endringene på en egen gren og åpne en pull request.
2. Hvis PR-en endrer noe under `src/supabase/`:
   1. Kjør backend-workflowen fra PR-grenen (*Use workflow from: <grenen>*) med **dry_run** på. Sjekk i loggen at bare de forventede migreringene står på listen.
   2. Kjør workflowen på nytt fra samme gren uten dry_run.
   3. Har det kommet nye Edge Function-secrets, sett dem før funksjonene deployes (`supabase --workdir src secrets set ...`).
   4. Har `cron.sql` endret seg, kjør `select cron.unschedule('sync-openathlete-hourly');` og deretter den nye `cron.sql` i SQL Editor.
3. Merge PR-en til `main`. Pages-workflowen publiserer frontend og dokumentasjon automatisk.
4. Verifiser (se under).

Migreringer kjøres bare én gang og må aldri redigeres etter at de er kjørt i produksjon. Endringer lages som en ny fil med `supabase --workdir src migration new <navn>`.

Under en pågående aksjon bør du deploye utenom hele timen (cron kjører på minutt 0) og helst på kveldstid.

## Verifisering etter deploy

* Åpne appen og sjekk at banneret viser riktig fase og datoer.
* Logg inn som administrator og sjekk at administratorpanelet vises og at deltakerlisten laster.
* Kjør synken manuelt og les svaret:

  ```sh
  curl -X POST https://<project-ref>.supabase.co/functions/v1/sync-openathlete \
    -H "Authorization: Bearer <service-role-key>" -H "x-sync-secret: <SYNC_SECRET>"
  ```

  Før startdato svarer funksjonen med `skipped: "Aksjonen har ikke startet."`. I aksjonsperioden skal `activity_sync_failures` være 0 og `unmatched_athletes` (antall) bør bare telle klubbmedlemmer som ikke er påmeldt i appen. Feil per utøver står i loggen.
* Se etter feil i *Edge Functions → Logs* i Supabase Dashboard.

### Før første aksjon: bekreft OpenAthlete-feltene

OpenAthlete dokumenterer ikke feltene i svaret fra `GET /event`. Synken leser derfor defensivt (id, startdato, sport, varighet i sekunder, distanse i meter og høydemeter fra flere mulige feltnavn) i `parseEvents` i `src/supabase/functions/_shared/openathlete.ts`. Før første aksjon må en testdeltaker ha registrert minst én økt fra klokke. Kjør synken og sammenlign *Mine aktiviteter som teller* i appen med økten i OpenAthlete (tid, distanse og høydemeter). Avviker enhetene, rett mappingen i `parseEvents` og deploy funksjonene på nytt.

Bekreft også OAuth-adressene (`OPENATHLETE_AUTHORIZE_URL`/`OPENATHLETE_TOKEN_URL`) ved å koble en testkonto, og at en manuell økt dukker opp i OpenAthlete med navnet «Aktivitetsaksjonen: manuell økt …». Registrer gjerne en økt med en annen type enn løping og sykling (for eksempel langrenn) og sjekk at OpenAthlete viser riktig sport. Appen sender sportskoden (for eksempel `NORDIC_SKI`) i feltet `sport`. Kommer økten inn som «annet», må mappingen i `src/supabase/functions/_shared/sports.ts` justeres.
