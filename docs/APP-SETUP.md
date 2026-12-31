# Kildekode og oppsett for Aktivitetsaksjonen

## Kildekode

Appens kildekode ligger under `src/`:

* `src/frontend/` inneholder den statiske GitHub Pages-appen: påmelding, lag, manuell registrering, *Mine aktiviteter som teller*, individuell resultatliste og lagliste med lagdetaljer, og administratorpanel.
* `src/supabase/migrations/` inneholder databasemigreringene, tabeller, RLS-policyer og RPC-er (blant annet aksjonsinnstillinger, poengberegning og resultatlister).
* `src/supabase/functions/` inneholder OAuth, TCX-import og OpenAthlete-synkronisering.
* `src/supabase/cron.sql` setter opp timeplanlagt synkronisering i Supabase Cron.

`docs/` inneholder dokumentasjon, arkitekturdiagrammer og onboarding-demoen. To GitHub Actions-workflows publiserer løsningen:

* `.github/workflows/deploy-backend.yml` (manuell) kjører databasemigreringer og deployer Edge Functions til Supabase.
* `.github/workflows/pages.yml` (automatisk ved push til `main`) publiserer appen som nettstedets startside. Dokumentasjonen gjøres om fra Markdown til nettsider med Jekyll og legges under `/docs/`, sammen med demoen. Backenden kan ikke ligge på GitHub Pages, som bare serverer statiske filer. Den kjører i Supabase og deployes med `deploy-backend.yml`.

| Hva | Adresse |
|---|---|
| Appen | `https://hdir.github.io/aktivitetsaksjonen/` |
| Dokumentasjon (forside) | `https://hdir.github.io/aktivitetsaksjonen/docs/` |
| Demo | `https://hdir.github.io/aktivitetsaksjonen/docs/demo.html` |
| Løsningsbeskrivelse | `https://hdir.github.io/aktivitetsaksjonen/losning.html` |

### Demoen og appen

`docs/demo.html` er en frittstående, klikkbar prototype av brukerflyten. Den har egen HTML, CSS og JavaScript med fiktive data og snakker ikke med Supabase eller OpenAthlete. Den er altså ikke bygget fra appens kode, og endringer i appen må gjøres i demoen for hånd hvis demoen skal vise dem.

Unntaket er aktivitetskatalogen. Demoen har en innebygd kopi av `src/frontend/sports.js` mellom markørene `<!-- sports.js:start -->` og `<!-- sports.js:end -->`, slik at den virker også når den åpnes alene. Kjør `node scripts/sync-demo-sports.mjs` etter endringer i `sports.js` (`--check` feiler hvis kopien er utdatert). Pages-workflowen kjører skriptet før publisering, så den publiserte demoen bruker alltid samme liste som appen.

## Publisering og drift

* [DEPLOY.md](DEPLOY.md): engangsoppsett, rekkefølgen for å deploye et nytt bygg og verifisering.
* [AKSJONSPERIODE.md](AKSJONSPERIODE.md): hvordan administratoren stiller inn aksjonen, hva som skjer når perioden starter og slutter, poengregler og e-postutsendinger.

Supabase CLI kjøres fra repo-roten med `--workdir src` (mappen over `supabase/`), for eksempel `supabase --workdir src db push`.

## Datagrunnlag og poeng

Synken henter hver deltakers økter fra OpenAthlete med `GET /event` (coach-tilgang) og lagrer dem i `participant_activities`. Manuelle økter lastes opp som TCX med `POST /activity-import/tcx` og lagres i samme tabell med en gang. Synken hopper over OpenAthlete-økter med navneprefikset «Aktivitetsaksjonen: manuell økt», så de ikke telles to ganger. Coach Dashboard (`GET /coach/dashboard`) hentes fortsatt og lagres som kontrollsum.

Alle tall på resultatlistene regnes ut fra `participant_activities`:

* 1 poeng per aktive minutt, maks `weekly_points_cap` (standard 300) per aksjonsuke (sju dager fra startdatoen).
* Total varighet telles i tillegg og avgjør ved likt antall poeng.
* Lagene rangeres på snittpoeng per deltaker. Lagstørrelsen (`team_capacity`, standard 6) settes i administratorpanelet.

## OpenAthlete-integrasjon som må avklares

OpenAthlete dokumenterer ikke feltene i svaret fra `GET /event`. `parseEvents` i `src/supabase/functions/_shared/openathlete.ts` leser derfor flere mulige feltnavn og antar varighet i sekunder og distanse/høyde i meter. Mappingen må kontrolleres mot et ekte svar før første aksjon (se [DEPLOY.md](DEPLOY.md)).

OAuth-authorization- og token-URL-ene er med vilje ikke hardkodet. OpenAthlete sin publiserte API-beskrivelse må bekreftes mot kontoen og OAuth-appen som skal brukes: authorization-code grant og token-responsen som funksjonen forventer (`accessToken`, `refreshToken`, valgfritt `expiresIn`/`expires_in`) må være støttet. Hvis dette ikke tilbys av OpenAthlete, kan ikke deltakerkobling og manuell import aktiveres med denne OAuth-flyten; ikke publiser som en ferdig produksjonsintegrasjon før dette er avklart.

Resultatlistene viser deltakernavn, lagnavn og summerte tall (poeng, tid, distanse, høydemeter og antall økter), men ikke den enkeltes aktivitetshistorikk. Bare deltakeren selv ser sine egne økter. Bruk bare data og samtykketekst som er godkjent for den aktuelle kampanjen.
