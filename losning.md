# Løsningsbeskrivelse

## Manuell registrering

Deltakerne registrerer gjennomførte aktiviteter manuelt bare i Aktivitetsaksjonens webapp. De oppgir aktivitetstype, dato, starttid og varighet, og kan legge inn distanse og høydemeter der det er relevant. Backenden lager en `.TCX`-fil av økten og laster den opp til deltakerens OpenAthlete-profil med `POST /activity-import/tcx`, slik at den teller på lik linje med synkroniserte økter.

### Skjema for manuell økt

* **Dato og starttid** fylles automatisk ut med dagens dato og klokkeslettet nå. Deltakeren kan endre begge før økten lagres. Datoen må ligge innenfor aksjonsperioden, og starttiden kan ikke ligge frem i tid.
* **Aktivitetstype** velges fra OpenAthletes standardliste over sporter, som er den samme som Strava bruker. Listen har 54 typer med norske navn, gruppert i kategorier som løp og gange, sykkel, ski og vinter, vann og padling, styrke og trening og ballspill. Multisport (triatlon og lignende) er utelatt fordi TCX-importen ikke støtter det.
* **Mest brukte først:** Øverst i listen vises deltakerens inntil seks mest brukte aktivitetstyper. Rekkefølgen bygger på aktivitetene som teller i aksjonen (både synkroniserte og manuelle) og tidligere valg på samme enhet. Nye deltakere ser et utvalg vanlige aktiviteter øverst.
* Aktivitetstypen sendes til OpenAthlete som sportskode (for eksempel `NORDIC_SKI`) i feltet `sport` ved TCX-importen, slik at økten får riktig type selv om TCX-formatet bare kjenner løping, sykling og «annet».

Katalogen ligger i `src/frontend/sports.js`, og en tilsvarende liste for backenden ligger i `src/supabase/functions/_shared/sports.ts`. De to må holdes like. Demoen har en innebygd kopi som oppdateres med `node scripts/sync-demo-sports.mjs`.

### Merking av opprinnelse

OpenAthlete-API-et har ingen egen parameter for hvor en TCX-fil kommer fra. Manuelle økter merkes derfor på tre måter:

* **Navn i OpenAthlete:** `Aktivitetsaksjonen: manuell økt (<aktivitetstype>)`, som vises i deltakerens kalender og i aktivitetslisten.
* **Notat i TCX-filen:** `Registrert manuelt i Aktivitetsaksjonen (Helsedirektoratet).`, eventuelt med høydemeter.
* **Forfatter i TCX-filen:** `<Author xsi:type="Application_t">` med navnet `Aktivitetsaksjonen`, som er standardfeltet i TCX-formatet for programmet som laget filen.

Navnet kan endres av deltakeren i OpenAthlete, og API-et dokumenterer ikke om notat og forfatter tas vare på. Den sikre koblingen er derfor Aktivitetsaksjonens egen database, som lagrer hver opplastede økt med dato og idempotensnøkkel.

## Automatisk import

OpenAthlete brukes bare til å hente synkroniserte aktiviteter til resultatlisten:

* **Garmin, Polar, COROS og Suunto:** Deltakeren kobler klokken direkte til OpenAthlete under *Connections*.
* **Apple Watch:** Deltakeren installerer OpenAthlete-appen på iPhone og gir den tilgang til treningsøkter i Apple Health. Appen importerer øktene direkte til OpenAthlete via `POST /activity-import/apple-health`, så Apple Watch-brukere trenger ikke Strava.
* **Strava:** Integrasjonen brukes bare av eksisterende Strava-brukere og Wahoo-brukere, siden OpenAthlete ikke har direkte Wahoo-integrasjon.

Deltakerne bør bare koble én kilde for de samme øktene. OpenAthlete avviser en Apple Health-økt med `409` hvis den samme økten allerede er synkronisert fra en annen kilde, for eksempel Strava.

## Mine aktiviteter som teller

På resultatsiden ser hver deltaker en personlig liste over aktivitetene som teller i konkurransen, med dato, aktivitetstype, varighet, distanse, høydemeter og kilde (for eksempel Garmin, Apple Watch, Strava eller manuell registrering). Over listen vises summen, slik at deltakeren kan kontrollere at bidraget til laget stemmer.

En aktivitet teller når den er:

* fullført, og ikke bare en planlagt økt i OpenAthlete-kalenderen,
* gjennomført innenfor aksjonsperioden,
* registrert bare én gang; samme økt fra flere kilder telles én gang.

Synkroniserte aktiviteter hentes hver time per deltaker med `GET /event?coach=true&athleteId=…&startDate=…&endDate=…&calendarSummary=true` og lagres i appens database. Manuelle økter lagres i databasen med en gang de lastes opp, og vises med kilden «registrert her». Synken hopper over OpenAthlete-økter med navneprefikset fra merkingen over, så de ikke telles to ganger. Listen er bare synlig for deltakeren selv; de felles resultatlistene viser bare summer.

## Påmelding og lag

Påmeldingen åpner så snart administratoren har satt datoene, slik at deltakerne kan melde seg på, opprette eller bli med på lag og koble OpenAthlete i god tid før start. Sen påmelding er tillatt helt til sluttdato, og deltakerne kan bytte lag i hele perioden. Lagstørrelsen er justerbar (standard 6).

## Poeng og resultatlister

* 1 poeng per aktive minutt, maks 300 poeng per aksjonsuke (sju dager regnet fra startdatoen). Taket er justerbart.
* Total varighet telles i tillegg og avgjør plasseringen ved likt antall poeng.
* Det er to resultatlister. Den individuelle listen vises som standard, og deltakerne kan bytte til lagkonkurransen. Begge kan sorteres på poeng, aktivitetstid, distanse og høydemeter. Hver rad viser alltid poeng, tid og distanse, og verdien det sorteres på, står uthevet til høyre. Høydemeter vises når listen sorteres på høydemeter.
* Lagene rangeres på snittpoeng per deltaker, slik at små og store lag kan konkurrere. Trykker man på et lag, vises lagets deltakere med antall aktiviteter, poeng og tid.

## Administrasjon og varsling

Administratorer (lagt inn med e-postadresse i databasen) får et eget panel i appen for å sette navn, start- og sluttdato, lagstørrelse, poengtak, frist for etterregistrering og kontaktadresse. Panelet viser oppsummering av påmeldte og har e-postmaler for «før start», «start» og «slutt». Administratoren kopierer adresselisten eller laster ned en CSV og sender fra en funksjonspostkasse i Outlook med adressene i Bcc. Se [AKSJONSPERIODE.md](docs/AKSJONSPERIODE.md) og [DEPLOY.md](docs/DEPLOY.md).

## Råd til deltakerne

Velg registreringsmåte etter hva du allerede bruker, og hold deg til én kilde:

* **Garmin, Polar, COROS eller Suunto:** Koble klokken direkte til OpenAthlete. Ikke koble Strava i tillegg, da kan samme økt komme inn to ganger.
* **Apple Watch:** Bruk OpenAthlete-appen på iPhone. Du trenger ikke Strava.
* **Bruker allerede Strava eller har Wahoo:** Koble Strava som eneste kilde, også hvis du har flere apper eller enheter som allerede synker dit.
* **Uten klokke, eller vil ikke dele treningsdata fra klokke/app:** Registrer øktene manuelt i webappen. Bare det du selv legger inn, blir brukt.
* **Glemt klokken en dag:** Registrer bare den økten manuelt, og sjekk «Mine aktiviteter som teller» for å unngå at samme økt registreres to ganger.
