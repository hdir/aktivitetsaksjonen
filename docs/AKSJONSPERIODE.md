# Aksjonsperioden: lengde, oppstart og avslutning

Denne siden forklarer hvordan administratoren stiller inn en aktivitetsaksjon, og hva som skjer for administratorer og deltakere før, under og etter perioden. Se [DEPLOY.md](DEPLOY.md) for hvordan løsningen publiseres og hvordan den første administratoren legges inn.

## Stille inn aksjonen

Logg inn i appen med en e-postadresse som står i tabellen `campaign_admins`. Panelet **Innstillinger for aksjonen** vises nederst på siden.

| Felt | Betydning | Grenser |
| --- | --- | --- |
| Navn på aksjonen | Vises i toppen av appen og i e-postmalene | 2–80 tegn |
| Startdato | Første dag aktiviteter teller | |
| Sluttdato | Siste dag aktiviteter teller (til og med) | Etter startdato, maks 91 dager totalt |
| Maks deltakere per lag | Lagstørrelse | 1–50, standard 6 |
| Dager for etterregistrering | Hvor lenge etter sluttdato synken og manuell registrering er åpne | 0–14, standard 3 |
| Maks poeng per uke | Tak per aksjonsuke | standard 300 |
| Kontaktadresse | Vises i bunnen av appen og i e-postmalene | |

Panelet viser lengden i dager og uker mens du skriver. En vanlig aksjon er 3–6 uker. Velg en startdato som er en mandag og en lengde i hele uker, for eksempel 28 dager. Da faller poengukene sammen med kalenderukene.

Alle datoer er norsk tid (Europe/Oslo). Innstillingene kan endres når som helst, også under aksjonen. Resultatlistene regnes ut på nytt fra aktivitetene hver gang de vises, så endrede datoer eller poengtak gjelder med en gang.

Uten administratorpanel (for eksempel før første administrator finnes) kan det samme gjøres i SQL Editor:

```sql
update public.campaign_settings
set name = 'Aktivitetsaksjonen 2027',
    start_date = '2027-03-01',
    end_date = '2027-03-28',
    team_capacity = 6,
    late_registration_days = 3,
    weekly_points_cap = 300,
    contact_email = 'aktivitetsaksjonen@helsedir.no'
where id = true;
```

## Fasene

Appen viser et banner som forteller deltakerne hvor aksjonen står.

| Fase | Når | Påmelding og lagbytte | Synk fra OpenAthlete | Manuell registrering | Resultatlister |
| --- | --- | --- | --- | --- | --- |
| Påmelding | Før startdato | Åpen | Hviler | Stengt | Viser påmeldte med 0 poeng |
| Aktiv | Startdato til og med sluttdato | Åpen | Hver time | Åpen for datoer i perioden | Oppdateres løpende |
| Etterregistrering | Inntil «dager for etterregistrering» etter sluttdato | Stengt | Hver time (fanger opp sene opplastinger) | Åpen for datoer i perioden | Oppdateres |
| Avsluttet | Etter etterregistreringen | Stengt | Stopper | Stengt | Endelige |

Banneret viser «Aksjonen er avsluttet» fra dagen etter sluttdato og nevner fristen for etterregistrering.

## Før aksjonen starter

**Administrator**

1. Sett datoer og innstillinger i panelet minst to uker før start.
2. Del lenken til appen og OpenAthlete-klubbens invitasjonslenke på intranett eller i e-post.
3. Send e-posten **Påminnelse før start** (se under) ca. en uke før start og gjerne igjen dagen før.
4. Følg med på deltakeroppsummeringen. Den viser antall påmeldte, lag, hvor mange som har koblet OpenAthlete, og fordelingen mellom klokke, Strava/Wahoo og manuell registrering. Deltakere som har valgt klokke eller Strava men ikke har koblet til, bør få en påminnelse.
5. Bekreft at synken fungerer med en testbruker (se [DEPLOY.md](DEPLOY.md)).

**Deltaker**

1. Logg inn med e-postlenke og meld deg på: navn, lag (bli med på et lag, opprett et nytt eller delta bare individuelt) og hvordan du registrerer aktivitet.
2. Har du klokke eller Strava: bli med i OpenAthlete-klubben via invitasjonslenken og koble kontoen i appen. Apple Watch-brukere installerer OpenAthlete-appen på iPhone. Strava trengs bare for eksisterende Strava-brukere og Wahoo-brukere.
3. Inviter kolleger til laget ditt. De kan melde seg på når som helst før og under aksjonen.

Økter fra før startdato teller ikke, selv om kontoen er koblet til.

## Når aksjonen starter

Ingenting må startes manuelt. Det som skjer automatisk på startdatoen:

* Banneret bytter til «Aksjonen pågår» med dagteller.
* Den timevise synken begynner å hente økter fra OpenAthlete. Første økter vises innen en time etter at de er lastet opp til OpenAthlete.
* Manuell registrering åpnes.
* Resultatlistene begynner å telle poeng.

**Administrator:** send e-posten **Aksjonen starter**. Sjekk etter første synk at aktiviteter dukker opp, og følg med på loggene første dag.

**Deltaker:** tren som vanlig. Klokke- og Strava-økter kommer automatisk. Andre økter registreres i appen under *Legg inn en økt*. Listen *Mine aktiviteter som teller* viser hva som er talt med.

## Under aksjonen

* **Sen påmelding** er tillatt helt til sluttdato. Økter fra hele perioden teller også for den som melder seg på sent.
* **Lagbytte** er tillatt hele perioden. Poengene følger deltakeren, så et lags poeng regnes alltid fra de som er på laget nå.
* **Poeng:** 1 poeng per aktive minutt, maks *Maks poeng per uke* per aksjonsuke. Aksjonsukene er blokker på sju dager regnet fra startdatoen. Total varighet telles i tillegg og avgjør ved likt antall poeng.
* **Resultatlister:** den individuelle listen vises som standard; deltakerne kan bytte til lagkonkurransen. Lagene rangeres på snittpoeng per deltaker, slik at små lag kan konkurrere med store. Trykker man på et lag, vises lagets deltakere med antall aktiviteter og poeng.

## Når aksjonen er over

* Dagen etter sluttdato viser banneret at aksjonen er avsluttet. Påmelding og lagbytte stenges.
* I etterregistreringsdagene kan deltakerne fortsatt registrere glemte økter manuelt, og synken henter sene klokkeopplastinger, men bare for datoer i perioden.
* Etter etterregistreringen stopper synken og resultatene er endelige.

**Administrator:** send e-posten **Aksjonen er avsluttet** når etterregistreringen er over, med lenke til resultatlistene. Slett eller anonymiser deltakerdata etter avtalt frist, slik samtykketeksten lover.

## E-post til deltakerne

Supabase Auth har allerede e-postadressen til alle påmeldte, så det trengs ingen egen adresseliste. Det anbefales å opprette en **funksjonspostkasse**, for eksempel `aktivitetsaksjonen@helsedir.no`. Den brukes som avsender for utsendingene, som kontaktadresse i appen og helst også som SMTP-avsender for innloggingslenkene. Da går svar ikke til én persons innboks, og flere i arrangørgruppen kan følge opp.

Slik sender du en utsending:

1. Velg mal i administratorpanelet: **Påminnelse før start**, **Aksjonen starter** eller **Aksjonen er avsluttet**. Teksten fylles ut med navn, datoer, poengtak og lenke.
2. Trykk **Kopier e-postadresser** og lim dem inn i **Bcc** i Outlook (aldri i Til/Kopi). Ved mange mottakere kan det være nødvendig å dele listen i flere utsendinger.
3. Kopier emne og tekst fra malen og send fra funksjonspostkassen.

**Last ned deltakerliste (CSV)** gir en fil med navn, e-post, lag, registreringsmåte og om OpenAthlete er koblet til. Den kan brukes til flettede utsendinger eller for å purre på dem som ikke har koblet kontoen. Filen inneholder personopplysninger og skal slettes etter bruk.

| Når | Mal |
| --- | --- |
| 1–2 uker før start, og eventuelt dagen før | Påminnelse før start |
| Startdagen | Aksjonen starter |
| Etter at etterregistreringen er over | Aksjonen er avsluttet |
