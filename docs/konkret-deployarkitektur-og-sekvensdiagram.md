# Løsnings- og deployarkitektur – Aktivitetsaksjonen 2.0

Dette dokumentet beskriver utkast til tekniske arkitekturen, hosting- og deployoppsettet (GitHub Pages + Supabase + OpenAthlete), samt OAuth- og dataflyten for **Aktivitetsaksjonen 2.0** i Helsedirektoratet.

## Demo app

Appens kildekode og oppsett er beskrevet i [APP-SETUP.md](./APP-SETUP.md). Frontend-koden ligger i `src/frontend/`.

[Åpne onboarding-demoen](./demo.html)

## 1. Overordnet arkitektur

Løsningen benytter **OpenAthlete (hosted)** som én felles treningsdatabase («sannhetskilde») for alle ~200 deltakere, kombinert med en lettvekts webapp på GitHub Pages og en Supabase-backend for påmelding, lagadministrasjon, manuell `.TCX`-opplasting og resultatlister.

![Konkret deployarkitektur for Aktivitetsaksjonen](./konkret-deployarkitektur.svg)

[Åpne den redigerbare deployarkitekturen i draw.io](./konkret-deployarkitektur.drawio).

---

## 2. Hosting og deployering («0-kroners stakken»)

For ~200 brukere over en 3–6 ukers kampanjeperiode holder løsningen seg godt innenfor gratisnivåene (Free Tier) til GitHub og Supabase:

| Komponent | Tjeneste | Kostnad | Deployering og oppsett |
| :--- | :--- | :--- | :--- |
| **Frontend** | **GitHub Pages** | 0 kr | Kildekoden ligger i `src/frontend/`. GitHub Actions bygger og publiserer appen og dokumentasjonen til Pages ved `git push`. |
| **Database & Auth** | **Supabase** (EU-region) | 0 kr | Opprett prosjekt i **EU North (Stockholm)** eller **EU Central (Frankfurt)** for GDPR-etterlevelse. Aktiver passordfri innlogging (Magic Link / OTP) og tabeller for `users`, `teams` og `leaderboard`. |
| **Serverless API** | **Supabase Edge Functions** | 0 kr | TypeScript/Deno-funksjonene `/oauth-callback` (utveksler OAuth-kode), `/upload-tcx` (genererer `.TCX` og laster opp til OpenAthlete) og `/sync-openathlete` (henter aktiviteter og oppdaterer resultatlistene). |
| **Synk-jobb** | **Supabase Cron** | 0 kr | Supabase Cron (`pg_cron` + `pg_net`) kaller `/sync-openathlete` hver time. Funksjonen henter nye aktiviteter via OpenAthlete Coach/Club API, summerer metrikker og oppdaterer resultatlistene direkte i Supabase. |
| **Treningsplattform** | **OpenAthlete (Hosted)** | ~50 kr/mnd | Én dedikert organisasjonskonto (`aktivitetsaksjonen@...`) med Supporter/Coach-plan oppretter klubben og genererer OAuth-app (`CLIENT_ID` / `CLIENT_SECRET`). |

### Nødvendige miljøvariabler (Secrets)
* **I GitHub Pages (offentlig i frontend-kode):**
  * `SUPABASE_URL` og `SUPABASE_ANON_KEY` (beskyttet av Row Level Security i databasen)
  * `OPENATHLETE_CLIENT_ID` og `OPENATHLETE_REDIRECT_URI`
* **I Supabase Edge Functions (hemmelige servervariabler):**
  * `OPENATHLETE_CLIENT_SECRET` *(må aldri eksponeres i frontend)*
  * `SUPABASE_SERVICE_ROLE_KEY`
* **I Supabase (Edge Function secrets / Vault):**
  * `OPENATHLETE_COACH_TOKEN` (for å lese aktiviteter for klubbens medlemmer)
  * `SUPABASE_SERVICE_ROLE_KEY` (brukes bare server-side)

---

## 3. Sekvensdiagram: OAuth-flyt og aktivitetsregistrering

Diagrammet under viser innlogging, OAuth-kobling mot OpenAthlete, opplasting av manuelle `.TCX`-økter og den timeplanlagte synkroniseringen av aktivitetsdata fra Supabase.

![Sekvensdiagram for OAuth-flyt og aktivitetsregistrering](./sekvensdiagram-oauth-aktivitetsaksjonen.svg)

[Åpne det redigerbare sekvensdiagrammet i draw.io](./sekvensdiagram-oauth-aktivitetsaksjonen.drawio).

Sekvensen inkluderer klokke-, Apple Health- og Strava-tilkobling, det alternative manuelle `.TCX`-løpet og Supabase Cron som utløser Edge Function for å hente nye aktiviteter og oppdatere resultatlisten hver time.

---

## 4. Brukeropplevelse og personvern (GDPR)

* **Klokkebrukere:** Kobler Garmin, Polar, COROS eller Suunto én gang under *Connections* i OpenAthlete.
* **Apple Watch-brukere:** Installerer OpenAthlete-appen på iPhone og gir den tilgang til treningsøkter i Apple Health. Appen importerer øktene direkte til OpenAthlete, så Strava trengs ikke.
* **Strava-brukere:** Bare eksisterende Strava-brukere og Wahoo-brukere kobler Strava under *Connections*.
* **Synkronisering:** Økter fra alle kildene havner i klubben i OpenAthlete. Supabase Cron starter en Edge Function hver time, som henter nye aktiviteter og oppdaterer resultatlisten.
* **Mine aktiviteter som teller:** Hver deltaker ser en personlig liste over aktivitetene som teller, med kilde og sum. Synkroniserte aktiviteter og manuelle `.TCX`-økter hentes enkeltvis med `GET /event?coach=true&athleteId=…` for aksjonsperioden. Manuelle økter kjennes igjen på navnet `Aktivitetsaksjonen: manuell økt (…)` og på oppføringen i Supabase. Listen vises bare for deltakeren selv.
* **Manuelle brukere:** Aktiverer OpenAthlete-loggen med ett klikk (OAuth) ved påmelding, og logger økter direkte i webappen. Backenden konverterer økten til `.TCX` slik at den teller på lik linje med klokkeøkter.
* **Personvern og sletting:** Deltakerne samtykker ved påmelding til at summerte metrikker (tid, distanse, høydemeter og antall økter) vises på intern resultatliste. Etter kampanjeslutt (3–6 uker) slettes databasen i Supabase og medlemslisten i OpenAthlete.
