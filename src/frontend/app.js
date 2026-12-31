(function () {
  "use strict";

  const config = window.ACTIVITY_APP_CONFIG || {};
  const elements = Object.fromEntries(
    Array.from(document.querySelectorAll("[id]"), (element) => [element.id, element])
  );
  const configured = Boolean(config.supabaseUrl && config.supabaseAnonKey);
  let supabase;
  let profile;
  let teams = [];
  let pendingActivityKey = null;
  let pendingActivityFingerprint = null;

  function showNotice(message, isError) {
    elements.notice.textContent = message;
    elements.notice.classList.toggle("error", Boolean(isError));
    elements.notice.hidden = false;
  }

  function clearNotice() {
    elements.notice.hidden = true;
    elements.notice.textContent = "";
    elements.notice.classList.remove("error");
  }

  function setBusy(form, busy) {
    for (const button of form.querySelectorAll("button[type=submit]")) {
      button.disabled = busy;
    }
  }

  function describeError(error) {
    return error && error.message ? error.message : "En uventet feil oppstod.";
  }

  function reveal(view) {
    for (const id of ["auth-panel", "registration-panel", "dashboard", "configuration-warning"]) {
      elements[id].hidden = id !== view;
    }
  }

  async function loadTeams() {
    const { data, error } = await supabase.rpc("list_teams");
    if (error) throw error;
    teams = data || [];
    elements["team-choice"].replaceChildren();

    for (const team of teams) {
      const option = document.createElement("option");
      option.value = team.id;
      option.textContent = `${team.name} (${team.member_count}/${team.capacity})`;
      option.disabled = team.available_spots < 1;
      elements["team-choice"].append(option);
    }

    const existingChoice = elements["registration-form"].querySelector('input[name="teamMode"][value="existing"]');
    existingChoice.disabled = teams.every((team) => team.available_spots < 1);
    if (existingChoice.disabled) {
      elements["registration-form"].querySelector('input[name="teamMode"][value="new"]').checked = true;
      updateRegistrationFields();
    }
  }

  function updateRegistrationFields() {
    const mode = elements["registration-form"].querySelector('input[name="teamMode"]:checked').value;
    elements["team-choice"].disabled = mode !== "existing";
    elements["new-team-name"].disabled = mode !== "new";
    elements["new-team-name"].required = mode === "new";
  }

  async function loadProfile(user) {
    const { data, error } = await supabase.from("profiles")
      .select("id, full_name, team_id, activity_method, consent_at")
      .eq("id", user.id)
      .maybeSingle();
    if (error) throw error;
    profile = data;
    if (!profile || !profile.consent_at) {
      await loadTeams();
      elements["registration-email"].textContent = user.email || "";
      elements["full-name"].value = profile && profile.full_name ? profile.full_name : "";
      reveal("registration-panel");
      return;
    }

    const team = teams.find((entry) => entry.id === profile.team_id);
    elements["welcome-heading"].textContent = `Hei, ${profile.full_name}`;
    elements["profile-team"].textContent = team ? `Lag: ${team.name}` : "Du deltar individuelt.";
    reveal("dashboard");
    await Promise.all([loadConnectionStatus(), loadLeaderboard()]);
  }

  async function loadConnectionStatus() {
    const { data, error } = await supabase.rpc("openathlete_is_connected");
    if (error) throw error;
    const connected = data === true;
    elements["connection-status"].textContent = connected
      ? "Kontoen er koblet til."
      : "Ikke koblet til ennå.";
    elements["connect-openathlete"].textContent = connected
      ? "Koble til på nytt"
      : "Koble til OpenAthlete";
    elements["openathlete-help"].textContent = config.openAthleteJoinUrl
      ? "Koble først OpenAthlete-kontoen din til klubbens invitasjonslenke hvis du bruker klokke, Apple Watch eller Strava."
      : "Be arrangørene om klubbens OpenAthlete-invitasjonslenke.";
    elements["openathlete-join-link"].hidden = !config.openAthleteJoinUrl;
    if (config.openAthleteJoinUrl) elements["openathlete-join-link"].href = config.openAthleteJoinUrl;
  }

  function formatDuration(seconds) {
    const hours = Math.floor(Number(seconds || 0) / 3600);
    const minutes = Math.floor((Number(seconds || 0) % 3600) / 60);
    return `${hours} t ${minutes} min`;
  }

  function formatDistance(meters) {
    return `${(Number(meters || 0) / 1000).toLocaleString("nb-NO", { maximumFractionDigits: 1 })} km`;
  }

  function renderLeaderboard(rows) {
    const sort = elements["leaderboard-sort"].value;
    const metric = {
      duration: "total_duration_seconds",
      distance: "total_distance_meters",
      elevation: "total_elevation_meters"
    }[sort];
    const ordered = [...rows].sort((a, b) => Number(b[metric] || 0) - Number(a[metric] || 0));
    const currentTeamId = profile && profile.team_id;
    elements.leaderboard.replaceChildren();

    if (!ordered.length) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "Resultatene vises her etter at aktiviteter er synkronisert.";
      elements.leaderboard.append(empty);
      return;
    }

    for (const [index, team] of ordered.entries()) {
      const row = document.createElement("article");
      row.className = "team-row";
      if (team.team_id && team.team_id === currentTeamId) row.classList.add("current");
      const details = document.createElement("div");
      const name = document.createElement("p");
      name.className = "team-name";
      name.textContent = `${index + 1}. ${team.team_name}${team.team_id === currentTeamId ? " (ditt lag)" : ""}`;
      const meta = document.createElement("p");
      meta.className = "team-meta";
      meta.textContent = `${team.member_count} deltakere · ${formatDistance(team.total_distance_meters)} · ${Number(team.total_elevation_meters || 0).toLocaleString("nb-NO")} hm · ${team.activity_count} økter`;
      const score = document.createElement("span");
      score.className = "team-score";
      score.textContent = sort === "duration"
        ? formatDuration(team.total_duration_seconds)
        : sort === "distance"
          ? formatDistance(team.total_distance_meters)
          : `${Number(team.total_elevation_meters || 0).toLocaleString("nb-NO")} hm`;
      details.append(name, meta);
      row.append(details, score);
      elements.leaderboard.append(row);
    }
  }

  async function loadLeaderboard() {
    const { data, error } = await supabase.rpc("get_leaderboard");
    if (error) throw error;
    renderLeaderboard(data || []);
    elements["leaderboard-updated"].textContent = `Sist vist: ${new Date().toLocaleString("nb-NO")}. Aktivitetsdata synkroniseres hver time.`;
  }

  async function sendMagicLink(event) {
    event.preventDefault();
    clearNotice();
    const form = event.currentTarget;
    setBusy(form, true);
    try {
      const email = elements["login-email"].value.trim();
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: window.location.origin + window.location.pathname }
      });
      if (error) throw error;
      showNotice("Innloggingslenke sendt. Sjekk e-posten din.", false);
    } catch (error) {
      showNotice(describeError(error), true);
    } finally {
      setBusy(form, false);
    }
  }

  async function register(event) {
    event.preventDefault();
    clearNotice();
    const formElement = event.currentTarget;
    setBusy(formElement, true);
    try {
      const form = new FormData(formElement);
      const mode = form.get("teamMode");
      const { error } = await supabase.rpc("register_participant", {
        p_full_name: String(form.get("fullName")).trim(),
        p_team_mode: mode,
        p_team_id: mode === "existing" ? form.get("teamId") : null,
        p_new_team_name: mode === "new" ? String(form.get("newTeamName")).trim() : null,
        p_activity_method: form.get("activityMethod"),
        p_consent: elements.consent.checked
      });
      if (error) throw error;
      const { data: sessionData } = await supabase.auth.getSession();
      await loadTeams();
      await loadProfile(sessionData.session.user);
      showNotice("Påmeldingen er registrert.", false);
    } catch (error) {
      showNotice(describeError(error), true);
      await loadTeams().catch((loadError) => showNotice(describeError(loadError), true));
    } finally {
      setBusy(formElement, false);
    }
  }

  async function connectOpenAthlete() {
    clearNotice();
    try {
      const { data, error } = await supabase.functions.invoke("oauth-start");
      if (error) throw error;
      if (!data || !data.authorize_url) throw new Error("OpenAthlete-integrasjonen er ikke konfigurert.");
      window.location.assign(data.authorize_url);
    } catch (error) {
      showNotice(describeError(error), true);
    }
  }

  async function importActivity(event) {
    event.preventDefault();
    clearNotice();
    const form = event.currentTarget;
    setBusy(form, true);
    try {
      const distance = elements["activity-distance"].value;
      const elevation = elements["activity-elevation"].value;
      const fingerprint = [
        elements["activity-sport"].value,
        elements["activity-date"].value,
        elements["activity-duration"].value,
        distance,
        elevation
      ].join("|");
      if (fingerprint !== pendingActivityFingerprint) {
        pendingActivityFingerprint = fingerprint;
        pendingActivityKey = crypto.randomUUID();
      }
      const payload = {
        idempotency_key: pendingActivityKey,
        sport: elements["activity-sport"].value,
        date: elements["activity-date"].value,
        duration_minutes: Number(elements["activity-duration"].value),
        distance_meters: distance === "" ? null : Math.round(Number(distance) * 1000),
        elevation_meters: elevation === "" ? null : Number(elevation)
      };
      const { error } = await supabase.functions.invoke("upload-tcx", { body: payload });
      if (error) throw error;
      form.reset();
      pendingActivityFingerprint = null;
      pendingActivityKey = null;
      elements["activity-date"].value = new Date().toISOString().slice(0, 10);
      showNotice("Økten er importert. Resultatlisten oppdateres ved neste synkronisering.", false);
      try {
        await loadLeaderboard();
      } catch (error) {
        showNotice(`Økten er importert, men resultatlisten kunne ikke oppdateres: ${describeError(error)}`, true);
      }
    } catch (error) {
      showNotice(describeError(error), true);
    } finally {
      setBusy(form, false);
    }
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) showNotice(describeError(error), true);
  }

  async function start() {
    const oauthResult = new URLSearchParams(window.location.search).get("openathlete");
    if (oauthResult) {
      window.history.replaceState({}, "", window.location.pathname);
      if (oauthResult === "connected") showNotice("OpenAthlete-kontoen er koblet til.", false);
      else showNotice("OpenAthlete-tilkoblingen ble ikke fullført.", true);
    }

    if (!configured || !window.supabase) {
      reveal("configuration-warning");
      return;
    }

    supabase = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey);
    elements["activity-date"].value = new Date().toISOString().slice(0, 10);
    elements["login-form"].addEventListener("submit", sendMagicLink);
    elements["registration-form"].addEventListener("submit", register);
    elements["registration-form"].addEventListener("change", updateRegistrationFields);
    elements["activity-form"].addEventListener("submit", importActivity);
    elements["connect-openathlete"].addEventListener("click", connectOpenAthlete);
    elements["sign-out"].addEventListener("click", signOut);
    elements["sign-out-registration"].addEventListener("click", signOut);
    elements["leaderboard-sort"].addEventListener("change", () => loadLeaderboard().catch((error) => showNotice(describeError(error), true)));

    supabase.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(async () => {
        clearNotice();
        if (!session) {
          profile = null;
          reveal("auth-panel");
          return;
        }
        try {
          await loadTeams();
          await loadProfile(session.user);
        } catch (error) {
          showNotice(describeError(error), true);
        }
      }, 0);
    });

    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (!data.session) {
      reveal("auth-panel");
      return;
    }
    await loadTeams();
    await loadProfile(data.session.user);
  }

  window.addEventListener("DOMContentLoaded", () => {
    start().catch((error) => {
      reveal(configured ? "auth-panel" : "configuration-warning");
      showNotice(describeError(error), true);
    });
  });
})();
