import { isRecord, readResponseError, serviceClient } from "./http.ts";

type TokenRow = {
  access_token: string;
  refresh_token: string;
  expires_at: string | null;
};

function readTokenRow(value: unknown): TokenRow {
  if (!isRecord(value) ||
      typeof value.access_token !== "string" ||
      typeof value.refresh_token !== "string" ||
      (value.expires_at !== null && typeof value.expires_at !== "string")) {
    throw new Error("OpenAthlete-tokenet har ugyldig format.");
  }
  return {
    access_token: value.access_token,
    refresh_token: value.refresh_token,
    expires_at: value.expires_at,
  };
}

function openAthleteBaseUrl(): string {
  return (Deno.env.get("OPENATHLETE_API_BASE_URL") || "https://api.openathlete.org").replace(/\/+$/, "");
}

function parseTokenResponse(value: unknown): { accessToken: string; refreshToken: string; expiresAt: string | null } {
  if (!isRecord(value) || typeof value.accessToken !== "string" || typeof value.refreshToken !== "string") {
    throw new Error("OpenAthlete returnerte et ugyldig token-svar.");
  }
  const expiresIn = Number(value.expiresIn ?? value.expires_in ?? 3300);
  return {
    accessToken: value.accessToken,
    refreshToken: value.refreshToken,
    expiresAt: Number.isFinite(expiresIn) && expiresIn > 0
      ? new Date(Date.now() + expiresIn * 1000).toISOString()
      : null,
  };
}

async function refreshToken(token: TokenRow): Promise<TokenRow> {
  const response = await fetch(`${openAthleteBaseUrl()}/auth/refresh-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken: token.refresh_token }),
  });
  if (!response.ok) {
    throw new Error(`Kunne ikke fornye OpenAthlete-innloggingen (${await readResponseError(response)}). Koble kontoen til på nytt.`);
  }
  const next = parseTokenResponse(await response.json());
  return {
    access_token: next.accessToken,
    refresh_token: next.refreshToken,
    expires_at: next.expiresAt,
  };
}

export async function userAccessToken(userId: string): Promise<string> {
  const client = serviceClient();
  const { data, error } = await client
    .from("openathlete_tokens")
    .select("access_token, refresh_token, expires_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`Kunne ikke lese OpenAthlete-tilkoblingen: ${error.message}`);
  if (!data) throw new Error("Koble OpenAthlete-kontoen til før du importerer en økt.");

  let token = readTokenRow(data);
  if (token.expires_at && Date.parse(token.expires_at) < Date.now() + 60_000) {
    token = await refreshToken(token);
    const { error: updateError } = await client
      .from("openathlete_tokens")
      .update({ ...token, updated_at: new Date().toISOString() })
      .eq("user_id", userId);
    if (updateError) throw new Error(`Kunne ikke lagre fornyet OpenAthlete-token: ${updateError.message}`);
  }
  return token.access_token;
}

export async function coachAccessToken(): Promise<string> {
  const client = serviceClient();
  const { data, error } = await client
    .from("openathlete_coach_tokens")
    .select("access_token, refresh_token, expires_at")
    .eq("id", true)
    .maybeSingle();
  if (error) throw new Error(`Kunne ikke lese coach-token: ${error.message}`);

  let token = data ? readTokenRow(data) : null;
  if (!token) {
    const accessToken = Deno.env.get("OPENATHLETE_COACH_TOKEN");
    const refresh = Deno.env.get("OPENATHLETE_COACH_REFRESH_TOKEN");
    if (!accessToken || !refresh) {
      throw new Error("Konfigurer OPENATHLETE_COACH_TOKEN og OPENATHLETE_COACH_REFRESH_TOKEN.");
    }
    token = { access_token: accessToken, refresh_token: refresh, expires_at: null };
    const { error: insertError } = await client.from("openathlete_coach_tokens").insert({ id: true, ...token });
    if (insertError) throw new Error(`Kunne ikke lagre coach-token: ${insertError.message}`);
  }

  if (token.expires_at && Date.parse(token.expires_at) < Date.now() + 60_000) {
    token = await refreshToken(token);
    const { error: updateError } = await client
      .from("openathlete_coach_tokens")
      .update({ ...token, updated_at: new Date().toISOString() })
      .eq("id", true);
    if (updateError) throw new Error(`Kunne ikke lagre fornyet coach-token: ${updateError.message}`);
  }
  return token.access_token;
}

export async function coachDashboard(start: string, end: string, accessToken: string): Promise<Response> {
  const url = new URL(`${openAthleteBaseUrl()}/coach/dashboard`);
  url.searchParams.set("start", `${start}T00:00:00.000Z`);
  url.searchParams.set("end", end);
  url.searchParams.set("compare", "false");
  return await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
}

export async function refreshCoachToken(): Promise<string> {
  const client = serviceClient();
  const { data, error } = await client
    .from("openathlete_coach_tokens")
    .select("access_token, refresh_token, expires_at")
    .eq("id", true)
    .single();
  if (error) throw new Error(`Kunne ikke hente coach-token: ${error.message}`);
  const token = await refreshToken(readTokenRow(data));
  const { error: updateError } = await client
    .from("openathlete_coach_tokens")
    .update({ ...token, updated_at: new Date().toISOString() })
    .eq("id", true);
  if (updateError) throw new Error(`Kunne ikke lagre fornyet coach-token: ${updateError.message}`);
  return token.access_token;
}

export function parseDashboard(value: unknown): Array<Record<string, unknown>> {
  if (!isRecord(value) || !Array.isArray(value.athletes)) {
    throw new Error("OpenAthlete Coach API returnerte ikke en athletes-liste.");
  }
  return value.athletes.filter(isRecord);
}

export function parseOAuthTokenResponse(value: unknown): ReturnType<typeof parseTokenResponse> {
  return parseTokenResponse(value);
}
