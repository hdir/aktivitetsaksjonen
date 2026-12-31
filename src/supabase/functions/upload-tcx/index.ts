import { authenticatedUser, errorResponse, handleOptions, isRecord, jsonResponse, readResponseError, serviceClient } from "../_shared/http.ts";
import { MANUAL_ACTIVITY_PREFIX, osloDate, userAccessToken } from "../_shared/openathlete.ts";

type ActivityInput = {
  idempotency_key: string;
  sport: string;
  date: string;
  started_at: string;
  duration_minutes: number;
  distance_meters: number | null;
  elevation_meters: number | null;
};

function validateInput(value: unknown): ActivityInput {
  if (!isRecord(value)) throw new Error("Ugyldige aktivitetsdata.");
  const key = value.idempotency_key;
  const sport = value.sport;
  const duration = Number(value.duration_minutes);
  const distance = value.distance_meters === null ? null : Number(value.distance_meters);
  const elevation = value.elevation_meters === null ? null : Number(value.elevation_meters);
  if (typeof key !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) {
    throw new Error("Ugyldig idempotency-nøkkel.");
  }
  if (!["Running", "Walking", "Biking", "Other"].includes(String(sport))) throw new Error("Ugyldig aktivitetstype.");
  // started_at is the start time chosen by the participant. Older clients only send a date, which then starts at 12:00 UTC.
  let startedAt: Date;
  if (typeof value.started_at === "string") {
    startedAt = new Date(value.started_at);
  } else if (typeof value.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.date)) {
    startedAt = new Date(`${value.date}T12:00:00.000Z`);
  } else {
    throw new Error("Ugyldig aktivitetsdato.");
  }
  if (Number.isNaN(startedAt.getTime())) throw new Error("Ugyldig starttidspunkt.");
  if (!Number.isInteger(duration) || duration < 1 || duration > 1440) throw new Error("Varigheten må være mellom 1 og 1440 minutter.");
  if (distance !== null && (!Number.isFinite(distance) || distance < 0 || distance > 1_000_000)) throw new Error("Ugyldig distanse.");
  if (elevation !== null && (!Number.isFinite(elevation) || elevation < 0 || elevation > 100_000)) throw new Error("Ugyldige høydemeter.");
  if (startedAt.getTime() > Date.now() + 5 * 60_000) throw new Error("Starttidspunktet kan ikke være i fremtiden.");
  return {
    idempotency_key: key,
    sport: String(sport),
    date: osloDate(startedAt),
    started_at: startedAt.toISOString(),
    duration_minutes: duration,
    distance_meters: distance,
    elevation_meters: elevation,
  };
}

function xmlEscape(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

const sportLabels: Record<string, string> = {
  Running: "løping",
  Walking: "gange",
  Biking: "sykling",
  Other: "styrke / annet",
};

// Name and notes are shown in OpenAthlete and mark the activity as registered manually in our app.
function activityName(input: ActivityInput): string {
  return `${MANUAL_ACTIVITY_PREFIX} (${sportLabels[input.sport]})`;
}

function activityNotes(input: ActivityInput): string {
  const elevation = input.elevation_meters === null ? "" : ` Høydemeter: ${input.elevation_meters}.`;
  return `Registrert manuelt i Aktivitetsaksjonen (Helsedirektoratet).${elevation}`;
}

function makeTcx(input: ActivityInput): string {
  const start = new Date(input.started_at);
  const end = new Date(start.getTime() + input.duration_minutes * 60_000);
  const sport = input.sport === "Running" ? "Running" : input.sport === "Biking" ? "Biking" : "Other";
  const distance = input.distance_meters ?? 0;
  return `<?xml version="1.0" encoding="UTF-8"?>` +
    `<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2 http://www.garmin.com/xmlschemas/TrainingCenterDatabasev2.xsd">` +
    `<Activities><Activity Sport="${sport}"><Id>${start.toISOString()}</Id><Lap StartTime="${start.toISOString()}">` +
    `<TotalTimeSeconds>${input.duration_minutes * 60}</TotalTimeSeconds><DistanceMeters>${distance}</DistanceMeters>` +
    `<Calories>0</Calories><Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod>` +
    `<Track><Trackpoint><Time>${start.toISOString()}</Time><DistanceMeters>0</DistanceMeters></Trackpoint>` +
    `<Trackpoint><Time>${end.toISOString()}</Time><DistanceMeters>${distance}</DistanceMeters></Trackpoint></Track>` +
    `</Lap><Notes>${xmlEscape(activityNotes(input))}</Notes></Activity></Activities>` +
    `<Author xsi:type="Application_t"><Name>Aktivitetsaksjonen</Name>` +
    `<Build><Version><VersionMajor>1</VersionMajor><VersionMinor>0</VersionMinor></Version></Build>` +
    `<LangID>no</LangID><PartNumber>000-00000-00</PartNumber></Author></TrainingCenterDatabase>`;
}

Deno.serve(async (request) => {
  const options = handleOptions(request);
  if (options) return options;
  if (request.method !== "POST") return errorResponse(request, "Metoden støttes ikke.", 405);

  try {
    const user = await authenticatedUser(request);
    const input = validateInput(await request.json());
    const supabase = serviceClient();
    const { data: existing, error: existingError } = await supabase
      .from("manual_activity_metrics")
      .select("id")
      .eq("user_id", user.id)
      .eq("idempotency_key", input.idempotency_key)
      .maybeSingle();
    if (existingError) throw new Error(`Kunne ikke kontrollere gjentatt innsending: ${existingError.message}`);
    if (existing) return jsonResponse(request, { imported: true, already_imported: true });

    const { data: campaign, error: campaignError } = await supabase
      .from("campaign_settings")
      .select("start_date, end_date, late_registration_days")
      .eq("id", true)
      .single();
    if (campaignError) throw new Error(`Kampanjeperioden kunne ikke leses: ${campaignError.message}`);
    const today = osloDate(new Date());
    if (today < campaign.start_date) {
      throw new Error(`Aksjonen starter ${campaign.start_date}. Du kan registrere økter fra og med startdatoen.`);
    }
    const lastRegistrationDay = new Date(`${campaign.end_date}T00:00:00Z`);
    lastRegistrationDay.setUTCDate(lastRegistrationDay.getUTCDate() + campaign.late_registration_days);
    if (today > lastRegistrationDay.toISOString().slice(0, 10)) {
      throw new Error("Fristen for å registrere økter i denne aksjonen har gått ut.");
    }
    if (input.date < campaign.start_date || input.date > campaign.end_date) {
      throw new Error("Aktivitetsdatoen må være innenfor aksjonsperioden.");
    }

    const accessToken = await userAccessToken(user.id);
    const form = new FormData();
    form.set("file", new Blob([makeTcx(input)], { type: "application/vnd.garmin.tcx+xml" }), "aktivitetsaksjonen.tcx");
    form.set("name", activityName(input));
    form.set("sport", input.sport === "Running" ? "Running" : input.sport === "Biking" ? "Biking" : "Other");
    const importUrl = new URL("/activity-import/tcx", Deno.env.get("OPENATHLETE_API_BASE_URL") || "https://api.openathlete.org");
    const response = await fetch(importUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    });
    if (response.status === 409) {
      throw new Error("Du har allerede en økt med samme starttid i OpenAthlete. Velg et annet klokkeslett.");
    }
    if (!response.ok) throw new Error(`OpenAthlete-import feilet (${await readResponseError(response)}).`);

    const { error: saveError } = await supabase.from("manual_activity_metrics").insert({
      user_id: user.id,
      idempotency_key: input.idempotency_key,
      activity_date: input.date,
      elevation_meters: input.elevation_meters ?? 0,
    });
    if (saveError) throw new Error(`Økten ble importert, men høydemeter kunne ikke lagres: ${saveError.message}`);
    const { error: listError } = await supabase.from("participant_activities").upsert({
      user_id: user.id,
      source: "manual",
      external_id: `manual:${input.idempotency_key}`,
      activity_date: input.date,
      started_at: input.started_at,
      name: activityName(input),
      sport: input.sport,
      duration_seconds: input.duration_minutes * 60,
      distance_meters: input.distance_meters,
      elevation_meters: input.elevation_meters ?? 0,
    }, { onConflict: "user_id,external_id" });
    if (listError) throw new Error(`Økten ble importert, men kunne ikke vises i aktivitetslisten: ${listError.message}`);
    return jsonResponse(request, { imported: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Kunne ikke importere aktiviteten.";
    return errorResponse(request, message, 400);
  }
});
