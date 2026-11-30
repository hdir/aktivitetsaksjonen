import { errorResponse, handleOptions, jsonResponse, requiredEnv, serviceClient } from "../_shared/http.ts";
import { coachAccessToken, coachDashboard, parseDashboard, refreshCoachToken } from "../_shared/openathlete.ts";

function secretMatches(received: string | null, expected: string): boolean {
  if (!received || received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < received.length; index++) {
    difference |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

Deno.serve(async (request) => {
  const options = handleOptions(request);
  if (options) return options;
  if (request.method !== "POST") return errorResponse(request, "Metoden støttes ikke.", 405);
  try {
    const syncSecret = requiredEnv("SYNC_SECRET");
    if (!secretMatches(request.headers.get("x-sync-secret"), syncSecret)) {
      return errorResponse(request, "Ugyldig synkroniseringsnøkkel.", 401);
    }
    const supabase = serviceClient();
    const { data: campaign, error: campaignError } = await supabase
      .from("campaign_settings")
      .select("start_date, end_date")
      .eq("id", true)
      .single();
    if (campaignError) throw new Error(`Kampanjeperioden kunne ikke leses: ${campaignError.message}`);
    const end = campaign.end_date
      ? new Date(`${campaign.end_date}T23:59:59.999Z`).toISOString()
      : new Date().toISOString();
    let accessToken = await coachAccessToken();
    let response = await coachDashboard(campaign.start_date, end, accessToken);
    if (response.status === 401) {
      accessToken = await refreshCoachToken();
      response = await coachDashboard(campaign.start_date, end, accessToken);
    }
    if (!response.ok) {
      const details = await response.text();
      throw new Error(`OpenAthlete Coach API svarte med ${response.status}: ${details.slice(0, 500)}`);
    }

    const dashboard: unknown = await response.json();
    const athletes = parseDashboard(dashboard);
    const { data: profiles, error: profilesError } = await supabase
      .from("profiles")
      .select("id, email")
      .not("consent_at", "is", null);
    if (profilesError) throw new Error(`Deltakerprofiler kunne ikke leses: ${profilesError.message}`);
    const profileByEmail = new Map<string, string>();
    for (const profile of profiles || []) {
      profileByEmail.set(profile.email.trim().toLowerCase(), profile.id);
    }
    const snapshots = [];
    let unmatchedAthletes = 0;

    for (const athlete of athletes) {
      if (typeof athlete.athleteId !== "number" || typeof athlete.email !== "string") {
        unmatchedAthletes++;
        continue;
      }
      const userId = profileByEmail.get(athlete.email.trim().toLowerCase());
      if (!userId) {
        unmatchedAthletes++;
        continue;
      }
      const completedTime = Number(athlete.completedTime);
      const completedDistance = Number(athlete.completedDistance);
      const completedSessions = Number(athlete.completedSessions);
      if (![completedTime, completedDistance, completedSessions].every(Number.isFinite) ||
          completedTime < 0 || completedDistance < 0 || completedSessions < 0) {
        throw new Error(`OpenAthlete returnerte ugyldige aktivitetsverdier for deltaker ${athlete.athleteId}.`);
      }
      snapshots.push({
        openathlete_athlete_id: String(athlete.athleteId),
        user_id: userId,
        period_start: campaign.start_date,
        period_end: end,
        completed_time_seconds: Math.round(completedTime),
        completed_distance_meters: completedDistance,
        completed_sessions: Math.round(completedSessions),
        synced_at: new Date().toISOString(),
      });
    }

    if (snapshots.length) {
      const { error: upsertError } = await supabase
        .from("team_activity_snapshots")
        .upsert(snapshots, { onConflict: "openathlete_athlete_id,period_start" });
      if (upsertError) throw new Error(`Aktivitetssammendrag kunne ikke lagres: ${upsertError.message}`);
    }
    return jsonResponse(request, {
      synced_athletes: snapshots.length,
      unmatched_athletes: unmatchedAthletes,
      period_start: campaign.start_date,
      period_end: end,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Aktivitetssynkroniseringen feilet.";
    console.error("OpenAthlete sync failed:", message);
    return errorResponse(request, message, 500);
  }
});
