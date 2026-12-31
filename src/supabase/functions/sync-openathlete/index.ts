import { errorResponse, handleOptions, jsonResponse, requiredEnv, serviceClient } from "../_shared/http.ts";
import {
  coachAccessToken,
  coachDashboard,
  coachEvents,
  MANUAL_ACTIVITY_PREFIX,
  osloDate,
  parseDashboard,
  parseEvents,
  refreshCoachToken,
} from "../_shared/openathlete.ts";

function secretMatches(received: string | null, expected: string): boolean {
  if (!received || received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < received.length; index++) {
    difference |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

async function mapWithLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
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
      .select("start_date, end_date, late_registration_days")
      .eq("id", true)
      .single();
    if (campaignError) throw new Error(`Kampanjeperioden kunne ikke leses: ${campaignError.message}`);

    // Nothing counts before the start date, and results are frozen a day after late registration closes.
    const today = osloDate(new Date());
    if (today < campaign.start_date) {
      return jsonResponse(request, { skipped: "Aksjonen har ikke startet.", start_date: campaign.start_date });
    }
    if (today > addDays(campaign.end_date, campaign.late_registration_days + 1)) {
      return jsonResponse(request, { skipped: "Aksjonen er avsluttet og resultatene er låst.", end_date: campaign.end_date });
    }
    const end = today > campaign.end_date
      ? `${campaign.end_date}T23:59:59.999Z`
      : new Date().toISOString();

    let accessToken = await coachAccessToken();
    let refreshing: Promise<string> | null = null;
    async function withCoachToken(call: (token: string) => Promise<Response>): Promise<Response> {
      const used = accessToken;
      let response = await call(used);
      if (response.status === 401) {
        // Parallel calls share one refresh, so a rotating refresh token is only used once.
        if (accessToken === used) {
          refreshing ??= refreshCoachToken().finally(() => { refreshing = null; });
          accessToken = await refreshing;
        }
        response = await call(accessToken);
      }
      return response;
    }

    const response = await withCoachToken((token) => coachDashboard(campaign.start_date, end, token));
    if (!response.ok) {
      const details = await response.text();
      throw new Error(`OpenAthlete Coach API svarte med ${response.status}: ${details.slice(0, 500)}`);
    }

    const athletes = parseDashboard(await response.json());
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
    const matched: Array<{ athleteId: string; userId: string }> = [];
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
      matched.push({ athleteId: String(athlete.athleteId), userId });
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

    // Per-activity list for "Mine aktiviteter som teller" and elevation. A failure for one athlete does not stop the rest.
    const activityResults = await mapWithLimit(matched, 5, async ({ athleteId, userId }) => {
      try {
        const eventsResponse = await withCoachToken((token) => coachEvents(athleteId, campaign.start_date, end, token));
        if (!eventsResponse.ok) throw new Error(`status ${eventsResponse.status}`);
        const activities = parseEvents(await eventsResponse.json())
          .filter((activity) => !activity.name?.startsWith(MANUAL_ACTIVITY_PREFIX))
          .map((activity) => ({ ...activity, activityDate: osloDate(new Date(activity.startedAt)) }))
          .filter((activity) => activity.activityDate >= campaign.start_date && activity.activityDate <= campaign.end_date);
        const syncedAt = new Date().toISOString();
        if (activities.length) {
          const { error } = await supabase.from("participant_activities").upsert(activities.map((activity) => ({
            user_id: userId,
            source: "openathlete",
            external_id: activity.externalId,
            activity_date: activity.activityDate,
            started_at: activity.startedAt,
            name: activity.name,
            sport: activity.sport,
            duration_seconds: activity.durationSeconds === null ? null : Math.round(activity.durationSeconds),
            distance_meters: activity.distanceMeters,
            elevation_meters: activity.elevationMeters,
            synced_at: syncedAt,
          })), { onConflict: "user_id,external_id" });
          if (error) throw new Error(error.message);
        }
        // Activities deleted in OpenAthlete are removed here as well.
        let stale = supabase.from("participant_activities")
          .delete()
          .eq("user_id", userId)
          .eq("source", "openathlete");
        if (activities.length) {
          stale = stale.not("external_id", "in", `(${activities.map((activity) => `"${activity.externalId.replaceAll('"', "")}"`).join(",")})`);
        }
        const { error: deleteError } = await stale;
        if (deleteError) throw new Error(deleteError.message);
        return { ok: true, count: activities.length };
      } catch (error) {
        console.error(`Activity sync failed for athlete ${athleteId}:`, error instanceof Error ? error.message : error);
        return { ok: false, count: 0 };
      }
    });

    return jsonResponse(request, {
      synced_athletes: snapshots.length,
      unmatched_athletes: unmatchedAthletes,
      synced_activities: activityResults.reduce((sum, result) => sum + result.count, 0),
      activity_sync_failures: activityResults.filter((result) => !result.ok).length,
      period_start: campaign.start_date,
      period_end: end,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Aktivitetssynkroniseringen feilet.";
    console.error("OpenAthlete sync failed:", message);
    return errorResponse(request, message, 500);
  }
});
