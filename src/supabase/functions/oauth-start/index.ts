import { authenticatedUser, errorResponse, handleOptions, jsonResponse, requiredEnv, serviceClient, sha256 } from "../_shared/http.ts";

Deno.serve(async (request) => {
  const options = handleOptions(request);
  if (options) return options;
  if (request.method !== "POST") return errorResponse(request, "Metoden støttes ikke.", 405);

  try {
    const user = await authenticatedUser(request);
    const authorizeUrl = new URL(requiredEnv("OPENATHLETE_AUTHORIZE_URL"));
    const clientId = requiredEnv("OPENATHLETE_CLIENT_ID");
    const redirectUri = requiredEnv("OPENATHLETE_REDIRECT_URI");
    const stateBytes = crypto.getRandomValues(new Uint8Array(32));
    const state = btoa(String.fromCharCode(...stateBytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    const stateHash = await sha256(state);
    const supabase = serviceClient();
    const { error } = await supabase.from("openathlete_oauth_states").insert({
      state_hash: stateHash,
      user_id: user.id,
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    if (error) throw new Error(`Kunne ikke opprette OAuth-tilstand: ${error.message}`);

    authorizeUrl.searchParams.set("response_type", "code");
    authorizeUrl.searchParams.set("client_id", clientId);
    authorizeUrl.searchParams.set("redirect_uri", redirectUri);
    authorizeUrl.searchParams.set("state", state);
    const scope = Deno.env.get("OPENATHLETE_OAUTH_SCOPE");
    if (scope) authorizeUrl.searchParams.set("scope", scope);
    return jsonResponse(request, { authorize_url: authorizeUrl.toString() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Kunne ikke starte OpenAthlete-tilkoblingen.";
    return errorResponse(request, message, 400);
  }
});
