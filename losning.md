# Løsningsbeskrivelse

## Manuell registrering

Deltakerne registrerer gjennomførte aktiviteter manuelt bare i Aktivitetsaksjonens webapp. De oppgir aktivitetstype, dato og varighet, og kan legge inn distanse og høydemeter der det er relevant. Backenden lager en `.TCX`-fil av økten og laster den opp til deltakerens OpenAthlete-profil med `POST /activity-import/tcx`, slik at den teller på lik linje med synkroniserte økter.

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

Synkroniserte og manuelle aktiviteter hentes per deltaker med `GET /event?coach=true&athleteId=…&startDate=…&endDate=…&calendarSummary=true`, siden også manuelle økter ligger i OpenAthlete som TCX-importer. Manuelle økter vises med kilden «Manuell (webapp)» ut fra merkingen over. Listen er bare synlig for deltakeren selv; den felles resultatlisten viser bare summer.

## Råd til deltakerne

Velg registreringsmåte etter hva du allerede bruker, og hold deg til én kilde:

* **Garmin, Polar, COROS eller Suunto:** Koble klokken direkte til OpenAthlete. Ikke koble Strava i tillegg, da kan samme økt komme inn to ganger.
* **Apple Watch:** Bruk OpenAthlete-appen på iPhone. Du trenger ikke Strava.
* **Bruker allerede Strava eller har Wahoo:** Koble Strava som eneste kilde, også hvis du har flere apper eller enheter som allerede synker dit.
* **Uten klokke, eller vil ikke dele treningsdata fra klokke/app:** Registrer øktene manuelt i webappen. Bare det du selv legger inn, blir brukt.
* **Glemt klokken en dag:** Registrer bare den økten manuelt, og sjekk «Mine aktiviteter som teller» for å unngå at samme økt registreres to ganger.
