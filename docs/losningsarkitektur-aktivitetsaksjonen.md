# Aktivitetsaksjonen 2.0  

## Forslag til løsningsarkitektur og brukerflyt

Oversikt over teknisk arkitektur, krav til deployering og brukeropplevelse for **Aktivitetsaksjonen** i Helsedirektoratet (~200 deltakere over 3–6 uker).

## 1. Løsningsarkitektur (3 komponenter)

Løsningen bruker **OpenAthlete (hosted)** som én felles treningsdatabase for alle deltakere, kombinert med en lettvekts webapp for påmelding, lagadministrasjon, manuell `.TCX`-opplasting og resultatlister:

![Diagram over løsningsarkitekturen for Aktivitetsaksjonen](./losningsarkitektur-aktivitetsaksjonen.svg)

[Åpne det redigerbare diagrammet i draw.io](./losningsarkitektur-aktivitetsaksjonen.drawio).

## 2. Hva som trengs for å deployere løsningen

| Del av løsningen | Hva som kreves | Konkret oppsett |
| :--- | :--- | :--- |
| **1. OpenAthlete-konto & API** | Én dedikert coach-konto + OAuth-app | • Opprett en egen organisasjonsbruker (f.eks. `aktivitetsaksjonen@...`) med Supporter/Coach-plan (€5/mnd) slik at arrangører også kan delta som vanlige utøvere.<br>• Opprett klubben og hent ut invitasjonslenke + API-nøkler (`CLIENT_ID` / `CLIENT_SECRET`) for OAuth og `.TCX`-import. |
| **2. Frontend (Webapp)** | Statisk webhotell | • Legg HTML/JS-koden i GitHub-repoet (`hdir/aktivitetsaksjonen`) og aktiver **GitHub Pages** (eller Vercel/Netlify). Ingen app-butikk eller installasjon nødvendig. |
| **3. Backend & Database** | Lettvekts database + 2 endepunkter + 1 cron-jobb | • **Database (f.eks. Supabase / PostgreSQL / SQLite):** 3 tabeller (`users`, `teams`, `leaderboard_cache`).<br>• **API-endepunkter (Serverless function):** (1) Påmelding + lagvalg, (2) OAuth-callback mot OpenAthlete, og (3) `.TCX`-generator som sender manuelle økter til `POST /activity-import/tcx`.<br>• **Cron-jobb (GitHub Action eller Vercel Cron hver time):** Henter nye aktiviteter for kampanjeperioden (3–6 uker) via Coach/Club API-et, summerer tid/distanse/høydemeter per lag og oppdaterer resultatlisten. |

---

## 3. Kort beskrivelse av brukeropplevelsen

Alle ansatte starter på **én felles nettside**, melder seg på, velger eller oppretter lag (sperret på maks 5–6 personer) og godtar personvernsamtykke. Deretter deles opplevelsen i tre enkle løp:

* **Klokkebrukere (Garmin, Polar, COROS, Suunto):**
  * *Oppstart (2 min):* Klikker seg videre til OpenAthlete via klubblenken og kobler til klokkemerket sitt én gang under *Connections*.
  * *I aksjonen:* Trener som vanlig. Klokken synkroniserer automatisk til OpenAthlete og inn på resultatlisten innen få minutter.
* **Strava-brukere (inkl. Apple Watch og Wahoo):**
  * *Oppstart (2 min):* Klikker seg videre til OpenAthlete via klubblenken og kobler til sin Strava-konto én gang under *Connections*.
  * *I aksjonen:* Økter fra Apple Watch eller Wahoo som går til Strava hentes automatisk inn i OpenAthlete og videre til resultatlisten.
* **Manuelle brukere (uten klokke/app):**
  * *Oppstart (1 min):* Klikker «Aktiver treningslogg» (OAuth mot OpenAthlete) én gang under påmelding.
  * *I aksjonen:* Åpner webappen når de har gått tur eller trent styrke, fyller ut dato, varighet, distanse og eventuelt høydemeter, og trykker *Lagre*. Backenden lager en `.TCX`-fil i bakgrunnen slik at økten teller på lik linje med klokkeøkter. *(Også klokkebrukere har tilgang til denne knappen hvis de glemmer klokken en dag.)*
