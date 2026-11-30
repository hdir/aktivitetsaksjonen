import { errorResponse, handleOptions, requiredEnv, serviceClient, sha256 } from "../_shared/http.ts";
import { parseOAuthTokenResponse } from "../_shared/openathlete.ts";

function redirectToApp(result: string, details?: string): Response {
  const url = new URL(requiredEnv("APP_URL"));
  url.searchParams.set("openathlete", result);
  if (details) url.searchParams.set("reason", details.slice(0, 180));
  return Response.redirect(url.toString(), 303);
}

Deno.serve(async (request) => {
  const options = handleOptions(request);
  if (options) return options;
  if (request.method !== "GET") return errorResponse(request, "Metoden støttes ikke.", 405);

  const callbackUrl = new URL(request.url);
  const providerError = callbackUrl.searchParams.get("error");
  if (providerError) return redirectToApp("error", callbackUrl.searchParams.get("error_description") || providerError);
  const code = callbackUrl.searchParams.get("code");
  const state = callbackUrl.searchParams.get("state");
  if (!code || !state) return redirectToApp("error", "Mangler kode eller sikkerhetstoken.");

  try {
    const supabase = serviceClient();
    const { data: userId, error: stateError } = await supabase.rpc("consume_openathlete_oauth_state", {
      p_state_hash: await sha256(state),
    });
    if (stateError) throw new Error(`OAuth-tilstanden kunne ikke valideres: ${stateError.message}`);
    if (typeof userId !== "string") throw new Error("OAuth-tilstanden er utløpt eller allerede brukt.");

    const tokenUrl = requiredEnv("OPENATHLETE_TOKEN_URL");
    const clientId = requiredEnv("OPENATHLETE_CLIENT_ID");
    const clientSecret = requiredEnv("OPENATHLETE_CLIENT_SECRET");
    const redirectUri = requiredEnv("OPENATHLETE_REDIRECT_URI");
    const response = await fetch(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
      }),
    });
    if (!response.ok) {
      const details = await response.text();
      throw new Error(`OpenAthlete token-utveksling feilet (${response.status}): ${details.slice(0, 300)}`);
    }

    const rawToken: unknown = await response.json();
    const token = parseOAuthTokenResponse(rawToken);
    const { error: saveError } = await supabase.from("openathlete_tokens").upsert({
      user_id: userId,
      access_token: token.accessToken,
      refresh_token: token.refreshToken,
      expires_at: token.expiresAt,
      updated_at: new Date().toISOString(),
    });
    if (saveError) throw new Error(`OpenAthlete-tokenet kunne ikke lagres: ${saveError.message}`);
    return redirectToApp("connected");
  } catch (error) {
    const message = error instanceof Error ? error.message : "OpenAthlete-tilkoblingen feilet.";
    console.error("OpenAthlete OAuth callback failed:", message);
    return redirectToApp("error", message);
  }
});
