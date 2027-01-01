(function () {
  "use strict";

  const config = window.ACTIVITY_APP_CONFIG || {};
  const elements = Object.fromEntries(
    Array.from(document.querySelectorAll("[id]"), (element) => [element.id, element])
  );
  const configured = Boolean(config.supabaseUrl && config.supabaseAnonKey);
  const DAY_MS = 86_400_000;
  let supabase;
  let campaign = null;
  let currentUser = null;
  let profile = null;
  let teams = [];
  let isAdmin = false;
  let editingRegistration = false;
  let leaderboardMode = "individual";
  let leaderboardRows = { individual: [], teams: [] };
  let openTeamId = null;
  let participants = [];
  let pendingActivityKey = null;
  let pendingActivityFingerprint = null;
  let myActivities = [];
  let activityTimeEdited = false;
  let sportChosen = false;
  const sports = window.ACTIVITY_SPORTS;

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

  function create(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  // Campaign dates are calendar days (YYYY-MM-DD) in Norwegian time, as returned by the server.
  function dayNumber(date) {
    return Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
  }

  function formatDate(date) {
    return new Date(`${date}T12:00:00Z`).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" });
  }

  function formatShortDate(date) {
    return new Date(`${date}T12:00:00Z`).toLocaleDateString("nb-NO", { weekday: "short", day: "numeric", month: "short" });
  }

  function formatDuration(seconds) {
    const total = Number(seconds || 0);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    return hours ? `${hours} t ${minutes} min` : `${minutes} min`;
  }

  function formatDistance(meters) {
    return `${(Number(meters || 0) / 1000).toLocaleString("nb-NO", { maximumFractionDigits: 1 })} km`;
  }

  function plural(count, singular, pluralForm) {
    return `${formatNumber(count)} ${Number(count) === 1 ? singular : pluralForm}`;
  }

  function formatNumber(value, digits) {
    return Number(value || 0).toLocaleString("nb-NO", { maximumFractionDigits: digits || 0 });
  }

  function manualRegistrationOpen() {
    if (!campaign) return false;
    return campaign.today >= campaign.start_date && campaign.today <= campaign.manual_registration_until;
  }

  async function loadCampaign() {
    const { data, error } = await supabase.rpc("get_campaign_status");
    if (error) throw error;
    campaign = data;
    renderCampaign();
  }

  function renderCampaign() {
    if (!campaign) return;
    const start = formatDate(campaign.start_date);
    const end = formatDate(campaign.end_date);
    elements["campaign-name"].textContent = campaign.name;
    elements["campaign-dates"].textContent = `${start} – ${end}`;
    document.title = `${campaign.name} – Helsedirektoratet`;

    const today = dayNumber(campaign.today);
    const length = dayNumber(campaign.end_date) - dayNumber(campaign.start_date) + 1;
    let phase;
    let headline;
    let text;
    if (campaign.phase === "registration") {
      const days = dayNumber(campaign.start_date) - today;
      phase = "Påmeldingen er åpen";
      headline = days === 1 ? `Aksjonen starter i morgen, ${start}` : `Aksjonen starter om ${days} dager, ${start}`;
      text = `Meld deg på, opprett eller bli med på et lag og koble til OpenAthlete allerede nå. Aktiviteter teller fra og med ${start} til og med ${end} (${length} dager).`;
    } else if (campaign.phase === "active") {
      const day = today - dayNumber(campaign.start_date) + 1;
      const left = dayNumber(campaign.end_date) - today;
      phase = "Aksjonen pågår";
      headline = `Dag ${day} av ${length}`;
      text = left === 0
        ? "Siste dag i dag! Alle aktiviteter til og med i dag teller."
        : `${left} dager igjen. Du kan fortsatt melde deg på og bytte lag. Aksjonen avsluttes ${end}.`;
    } else {
      phase = "Aksjonen er avsluttet";
      headline = "Takk for innsatsen!";
      text = campaign.today <= campaign.manual_registration_until
        ? `Glemte økter fra aksjonsperioden kan registreres manuelt til og med ${formatDate(campaign.manual_registration_until)}. Deretter er resultatene endelige.`
        : "Resultatlistene er endelige.";
    }
    elements["campaign-phase"].textContent = phase;
    elements["campaign-headline"].textContent = headline;
    elements["campaign-text"].textContent = text;
    elements["campaign-banner"].dataset.phase = campaign.phase;
    elements["campaign-banner"].hidden = false;

    elements["footer-text"].textContent = campaign.contact_email
      ? `${campaign.name} · Spørsmål om aksjonen, data eller sletting: ${campaign.contact_email}`
      : `${campaign.name} · Kontakt arrangørene ved spørsmål om data eller sletting.`;
    elements["points-rules"].textContent =
      `Slik telles det: 1 poeng per aktive minutt, maks ${campaign.weekly_points_cap} poeng per aksjonsuke (sju dager regnet fra startdatoen). ` +
      "Total varighet telles i tillegg og avgjør plasseringen ved likt antall poeng. I lagkonkurransen gjelder snittet av poengene til lagets deltakere.";
    renderManualAvailability();
  }

  function renderManualAvailability() {
    const open = manualRegistrationOpen();
    for (const field of elements["activity-form"].elements) field.disabled = !open;
    if (!campaign) return;
    if (campaign.phase === "registration") {
      elements["manual-status"].textContent = `Manuell registrering åpner ${formatDate(campaign.start_date)}, når aksjonen starter.`;
    } else if (!open) {
      elements["manual-status"].textContent = "Fristen for å registrere økter i denne aksjonen har gått ut.";
    } else {
      elements["manual-status"].textContent = "Økten lastes opp til OpenAthlete som en TCX-fil merket med Aktivitetsaksjonen, og vises straks i listen over aktivitetene dine.";
      setActivityDefaults(false);
    }
  }

  function localDateString(date) {
    const pad = (value) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  // Suggests today's date and the current time; the participant can adjust both.
  function setActivityDefaults(force) {
    if (!campaign) return;
    const now = new Date();
    const today = localDateString(now);
    const lastDay = today < campaign.end_date ? today : campaign.end_date;
    const dateField = elements["activity-date"];
    const timeField = elements["activity-time"];
    dateField.min = campaign.start_date;
    dateField.max = lastDay;
    const keepDate = !force && activityTimeEdited && dateField.value >= campaign.start_date && dateField.value <= lastDay;
    if (!keepDate) {
      dateField.value = lastDay < campaign.start_date ? campaign.start_date : lastDay;
      timeField.value = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      activityTimeEdited = false;
    }
  }

  function sportUsageKey() {
    return currentUser ? `aktivitetsaksjonen.sportUsage.${currentUser.id}` : null;
  }

  function storedSportUsage() {
    const key = sportUsageKey();
    if (!key) return {};
    try {
      const value = JSON.parse(window.localStorage.getItem(key) || "{}");
      return value && typeof value === "object" ? value : {};
    } catch {
      return {};
    }
  }

  function rememberSport(code) {
    const key = sportUsageKey();
    if (!key) return;
    const usage = storedSportUsage();
    const entry = usage[code] || { count: 0, last: 0 };
    usage[code] = { count: entry.count + 1, last: Date.now() };
    try {
      window.localStorage.setItem(key, JSON.stringify(usage));
    } catch {
      // Storage can be unavailable in private browsing; the list then relies on the activities only.
    }
  }

  // The participant's most used activity types: earlier manual registrations on this device plus the activities that count.
  function mostUsedSports() {
    const usage = {};
    const add = (code, count, last) => {
      if (!code) return;
      const entry = usage[code] || { count: 0, last: 0 };
      usage[code] = { count: entry.count + count, last: Math.max(entry.last, last) };
    };
    for (const [code, entry] of Object.entries(storedSportUsage())) add(sports.normalize(code), Number(entry.count) || 0, Number(entry.last) || 0);
    for (const activity of myActivities) {
      add(sports.normalize(activity.sport), 1, Date.parse(activity.started_at || activity.activity_date) || 0);
    }
    return Object.entries(usage)
      .sort((a, b) => b[1].count - a[1].count || b[1].last - a[1].last)
      .slice(0, 6)
      .map(([code]) => code);
  }

  function renderSportOptions() {
    const select = elements["activity-sport"];
    const selected = select.value;
    const top = mostUsedSports();
    const topGroup = top.length ? { label: "Dine mest brukte", codes: top } : { label: "Vanlige aktiviteter", codes: sports.defaults };
    const groups = [[topGroup.label, topGroup.codes.map((code) => [code, sports.label(code)])]];
    for (const [label, entries] of sports.groups) {
      groups.push([label, entries.filter(([code]) => !topGroup.codes.includes(code))]);
    }
    select.replaceChildren();
    for (const [label, entries] of groups) {
      if (!entries.length) continue;
      const group = document.createElement("optgroup");
      group.label = label;
      for (const [code, name] of entries) group.append(new Option(name, code));
      select.append(group);
    }
    select.value = sportChosen && selected && sports.label(selected) ? selected : topGroup.codes[0];
  }

  async function loadTeams() {
    const { data, error } = await supabase.rpc("list_teams");
    if (error) throw error;
    teams = data || [];
    elements["team-choice"].replaceChildren();

    for (const team of teams) {
      const option = document.createElement("option");
      const isCurrent = profile && profile.team_id === team.id;
      option.value = team.id;
      option.textContent = `${team.name} (${team.member_count}/${team.capacity})${isCurrent ? " – ditt lag" : ""}`;
      option.disabled = team.available_spots < 1 && !isCurrent;
      elements["team-choice"].append(option);
    }

    applyTeamAvailability();
  }

  function applyTeamAvailability() {
    const existingChoice = elements["registration-form"].querySelector('input[name="teamMode"][value="existing"]');
    existingChoice.disabled = !teams.some((team) => team.available_spots > 0 || (profile && profile.team_id === team.id));
    if (existingChoice.disabled && existingChoice.checked) {
      elements["registration-form"].querySelector('input[name="teamMode"][value="new"]').checked = true;
    }
    updateRegistrationFields();
  }

  function updateRegistrationFields() {
    const mode = elements["registration-form"].querySelector('input[name="teamMode"]:checked').value;
    elements["team-choice"].disabled = mode !== "existing";
    elements["new-team-name"].disabled = mode !== "new";
    elements["new-team-name"].required = mode === "new";
  }

  function showRegistration(editing) {
    editingRegistration = editing;
    const form = elements["registration-form"];
    const closed = campaign && campaign.phase === "ended";
    elements["registration-email"].textContent = currentUser ? currentUser.email || "" : "";
    elements["full-name"].value = profile && profile.full_name ? profile.full_name : "";
    elements["registration-heading"].textContent = editing ? "Endre påmelding" : "Opprett deltakerprofil";
    elements["registration-submit"].textContent = editing ? "Lagre endringer" : "Fullfør påmelding";
    elements["registration-cancel"].hidden = !editing;
    elements["consent-label"].hidden = editing;
    elements.consent.checked = editing;

    if (editing && profile) {
      const mode = profile.team_id ? "existing" : "individual";
      form.querySelector(`input[name="teamMode"][value="${mode}"]`).checked = true;
      if (profile.team_id) elements["team-choice"].value = profile.team_id;
      const method = form.querySelector(`input[name="activityMethod"][value="${profile.activity_method}"]`);
      if (method) method.checked = true;
    }
    for (const field of form.elements) {
      if (field.id !== "registration-cancel") field.disabled = closed;
    }
    if (!closed) applyTeamAvailability();
    if (closed) showNotice("Aksjonen er avsluttet. Påmelding og lagbytte er stengt.", true);
    reveal("registration-panel");
  }

  async function loadProfile(user) {
    currentUser = user;
    const { data, error } = await supabase.from("profiles")
      .select("id, full_name, team_id, activity_method, consent_at")
      .eq("id", user.id)
      .maybeSingle();
    if (error) throw error;
    profile = data;
    await loadTeams();
    if (!profile || !profile.consent_at) {
      showRegistration(false);
      return;
    }

    const team = teams.find((entry) => entry.id === profile.team_id);
    elements["welcome-heading"].textContent = `Hei, ${profile.full_name}`;
    elements["profile-team"].textContent = team
      ? `Lag: ${team.name} (${team.member_count}/${team.capacity}). Du er også med i den individuelle konkurransen.`
      : "Du deltar individuelt.";
    elements["edit-registration"].hidden = campaign && campaign.phase === "ended";
    reveal("dashboard");
    renderManualAvailability();
    await Promise.all([loadConnectionStatus(), loadMyActivities(), loadLeaderboard(), loadAdmin()]);
  }

  async function loadConnectionStatus() {
    const { data, error } = await supabase.rpc("openathlete_is_connected");
    if (error) throw error;
    const connected = data === true;
    elements["connection-status"].textContent = connected
      ? "Kontoen er koblet til."
      : "Ikke koblet til ennå. Koble til før aksjonen starter, så er du klar fra første dag.";
    elements["connect-openathlete"].textContent = connected ? "Koble til på nytt" : "Koble til OpenAthlete";
    elements["openathlete-help"].textContent = config.openAthleteJoinUrl
      ? "Bruker du klokke, Apple Watch eller Strava: bli først med i klubben via invitasjonslenken, og koble deretter kontoen hit."
      : "Be arrangørene om klubbens OpenAthlete-invitasjonslenke.";
    elements["openathlete-join-link"].hidden = !config.openAthleteJoinUrl;
    if (config.openAthleteJoinUrl) elements["openathlete-join-link"].href = config.openAthleteJoinUrl;
  }

  // Same rule as the server: one point per minute, capped per seven-day campaign week.
  function calculatePoints(activities) {
    const secondsPerWeek = new Map();
    for (const activity of activities) {
      const week = Math.floor((dayNumber(activity.activity_date) - dayNumber(campaign.start_date)) / 7);
      secondsPerWeek.set(week, (secondsPerWeek.get(week) || 0) + Number(activity.duration_seconds || 0));
    }
    let points = 0;
    for (const seconds of secondsPerWeek.values()) {
      points += Math.min(campaign.weekly_points_cap, Math.floor(seconds / 60));
    }
    return points;
  }

  async function loadMyActivities() {
    const { data, error } = await supabase.rpc("get_my_activities");
    if (error) throw error;
    const activities = data || [];
    myActivities = activities;
    renderSportOptions();
    const list = elements["my-activities"];
    list.replaceChildren();

    if (campaign.phase === "registration") {
      elements["my-activities-summary"].textContent = `Aktiviteter teller fra og med ${formatDate(campaign.start_date)}.`;
      return;
    }
    const totalSeconds = activities.reduce((sum, activity) => sum + Number(activity.duration_seconds || 0), 0);
    elements["my-activities-summary"].textContent = activities.length
      ? `${plural(activities.length, "økt", "økter")} · ${formatDuration(totalSeconds)} · ${formatNumber(calculatePoints(activities))} poeng`
      : "Ingen aktiviteter registrert ennå. Synkroniserte økter vises etter neste synkronisering (hver time).";

    for (const activity of activities) {
      const item = create("li", "activity-item");
      const details = create("div");
      const title = create("p", "activity-title", activity.source === "manual"
        ? `${sports.label(activity.sport) || "Manuell økt"} (manuell)`
        : activity.name || sports.label(activity.sport) || "Aktivitet");
      const parts = [formatShortDate(activity.activity_date)];
      if (activity.distance_meters) parts.push(formatDistance(activity.distance_meters));
      if (activity.elevation_meters) parts.push(`${formatNumber(activity.elevation_meters)} hm`);
      parts.push(activity.source === "manual" ? "registrert her" : "fra OpenAthlete");
      details.append(title, create("p", "team-meta", parts.join(" · ")));
      item.append(details, create("span", "team-score", formatDuration(activity.duration_seconds)));
      list.append(item);
    }
  }

  function sortRows(rows, mode) {
    const sort = elements["leaderboard-sort"].value;
    const duration = (row) => Number(row.total_duration_seconds || 0);
    const metric = {
      points: (row) => Number(mode === "teams" ? row.average_points : row.points),
      duration,
      distance: (row) => Number(row.total_distance_meters || 0),
      elevation: (row) => Number(row.total_elevation_meters || 0)
    }[sort];
    return [...rows].sort((a, b) => metric(b) - metric(a) || duration(b) - duration(a));
  }

  // The sorted metric is shown as the score; points, time and distance (and elevation when sorting by it) are always visible.
  function rowMetrics(row, mode) {
    const sort = elements["leaderboard-sort"].value;
    const values = {
      points: mode === "teams" ? `${formatNumber(row.average_points, 1)} poeng i snitt` : `${formatNumber(row.points)} poeng`,
      duration: formatDuration(row.total_duration_seconds),
      distance: formatDistance(row.total_distance_meters)
    };
    if (sort === "elevation") values.elevation = `${formatNumber(row.total_elevation_meters)} hm`;
    const others = Object.keys(values).filter((key) => key !== sort).map((key) => values[key]);
    return { score: values[sort], others };
  }

  function renderLeaderboard() {
    const mode = leaderboardMode;
    const rows = sortRows(leaderboardRows[mode], mode);
    elements["leaderboard-title"].textContent = mode === "teams" ? "Lagkonkurransen" : "Individuell resultatliste";
    elements["show-individual"].classList.toggle("active", mode === "individual");
    elements["show-teams"].classList.toggle("active", mode === "teams");
    elements["show-individual"].setAttribute("aria-pressed", String(mode === "individual"));
    elements["show-teams"].setAttribute("aria-pressed", String(mode === "teams"));
    elements.leaderboard.replaceChildren();

    if (!rows.length) {
      elements.leaderboard.append(create("p", "muted", mode === "teams"
        ? "Ingen lag har deltakere ennå."
        : "Ingen deltakere er påmeldt ennå."));
      return;
    }

    for (const [index, row] of rows.entries()) {
      const isMine = mode === "teams" ? row.team_id === (profile && profile.team_id) : row.is_me;
      const name = mode === "teams" ? row.team_name : row.participant_name;
      const metrics = rowMetrics(row, mode);
      const meta = [
        mode === "teams" ? plural(row.member_count, "deltaker", "deltakere") : row.team_name,
        ...metrics.others,
        plural(row.activity_count, "økt", "økter")
      ].filter(Boolean).join(" · ");

      const container = create(mode === "teams" ? "button" : "article", "team-row");
      if (isMine) container.classList.add("current");
      const details = create("span", "team-details");
      details.append(
        create("span", "team-name", `${index + 1}. ${name}${isMine ? (mode === "teams" ? " (ditt lag)" : " (deg)") : ""}`),
        create("span", "team-meta", meta)
      );
      container.append(details, create("span", "team-score", metrics.score));

      if (mode !== "teams") {
        elements.leaderboard.append(container);
        continue;
      }
      container.type = "button";
      container.setAttribute("aria-expanded", String(openTeamId === row.team_id));
      container.addEventListener("click", () => toggleTeam(row.team_id));
      const wrapper = create("div", "team-entry");
      wrapper.append(container);
      if (openTeamId === row.team_id) {
        const members = create("div", "team-members");
        members.id = `team-members-${row.team_id}`;
        members.append(create("p", "muted small", "Henter deltakere …"));
        container.setAttribute("aria-controls", members.id);
        wrapper.append(members);
        loadTeamMembers(row.team_id, members);
      }
      elements.leaderboard.append(wrapper);
    }
  }

  function toggleTeam(teamId) {
    openTeamId = openTeamId === teamId ? null : teamId;
    renderLeaderboard();
  }

  async function loadTeamMembers(teamId, container) {
    try {
      const { data, error } = await supabase.rpc("get_team_members", { p_team_id: teamId });
      if (error) throw error;
      const table = create("table", "members-table");
      const head = create("tr");
      for (const label of ["Deltaker", "Aktiviteter", "Poeng", "Tid"]) head.append(create("th", "", label));
      const thead = create("thead");
      thead.append(head);
      const body = create("tbody");
      for (const member of data || []) {
        const tr = create("tr", member.is_me ? "current" : "");
        tr.append(
          create("td", "", `${member.participant_name}${member.is_me ? " (deg)" : ""}`),
          create("td", "", String(member.activity_count)),
          create("td", "", formatNumber(member.points)),
          create("td", "", formatDuration(member.total_duration_seconds))
        );
        body.append(tr);
      }
      table.append(thead, body);
      container.replaceChildren(table);
    } catch (error) {
      container.replaceChildren(create("p", "muted small", `Deltakerne kunne ikke hentes: ${describeError(error)}`));
    }
  }

  async function loadLeaderboard() {
    const [individual, teamsResult] = await Promise.all([
      supabase.rpc("get_individual_leaderboard"),
      supabase.rpc("get_leaderboard")
    ]);
    if (individual.error) throw individual.error;
    if (teamsResult.error) throw teamsResult.error;
    leaderboardRows = { individual: individual.data || [], teams: teamsResult.data || [] };
    renderLeaderboard();
    elements["leaderboard-updated"].textContent = campaign.phase === "registration"
      ? "Listene viser påmeldte deltakere og lag. Poeng telles fra startdatoen."
      : `Sist oppdatert: ${new Date().toLocaleString("nb-NO")}. Synkroniserte aktiviteter hentes hver time. Trykk på et lag for å se deltakerne.`;
  }

  function setLeaderboardMode(mode) {
    leaderboardMode = mode;
    renderLeaderboard();
  }

  async function loadAdmin() {
    const { data, error } = await supabase.rpc("is_campaign_admin");
    if (error) throw error;
    isAdmin = data === true;
    elements["admin-panel"].hidden = !isAdmin;
    if (!isAdmin) return;
    elements["admin-name"].value = campaign.name;
    elements["admin-start"].value = campaign.start_date;
    elements["admin-end"].value = campaign.end_date;
    elements["admin-capacity"].value = campaign.team_capacity;
    elements["admin-late-days"].value = campaign.late_registration_days;
    elements["admin-points-cap"].value = campaign.weekly_points_cap;
    elements["admin-contact"].value = campaign.contact_email || "";
    updateAdminLength();
    await loadParticipants();
  }

  function updateAdminLength() {
    const start = elements["admin-start"].value;
    const end = elements["admin-end"].value;
    if (!start || !end) {
      elements["admin-length"].textContent = "";
      return;
    }
    const days = dayNumber(end) - dayNumber(start) + 1;
    elements["admin-length"].textContent = days > 0
      ? `Aksjonen varer ${days} dager (${formatNumber(days / 7, 1)} uker). Sync og manuell registrering stenger ${elements["admin-late-days"].value || 0} dager etter sluttdatoen.`
      : "Sluttdatoen må være samme dag som eller etter startdatoen.";
  }

  async function loadParticipants() {
    const { data, error } = await supabase.rpc("admin_list_participants");
    if (error) throw error;
    participants = data || [];
    const methods = { watch: 0, strava: 0, manual: 0 };
    for (const participant of participants) methods[participant.activity_method] = (methods[participant.activity_method] || 0) + 1;
    const connected = participants.filter((participant) => participant.openathlete_connected).length;
    const teamCount = new Set(participants.map((participant) => participant.team_name).filter(Boolean)).size;
    elements["admin-summary"].textContent =
      `Påmeldte: ${participants.length} på ${teamCount} lag · ${connected} har koblet til OpenAthlete · ` +
      `klokke: ${methods.watch}, Strava/Wahoo: ${methods.strava}, manuell: ${methods.manual}.`;
    renderEmailTemplate();
  }

  function renderEmailTemplate() {
    if (!campaign) return;
    const url = window.location.origin + window.location.pathname;
    const start = formatDate(campaign.start_date);
    const end = formatDate(campaign.end_date);
    const contact = campaign.contact_email ? `\n\nSpørsmål? Svar på denne e-posten eller skriv til ${campaign.contact_email}.` : "";
    const templates = {
      before: `Emne: ${campaign.name} starter ${start}\n\nHei!\n\nTakk for at du er med i ${campaign.name}. Aksjonen varer fra ${start} til og med ${end}.\n\nFør start:\n• Sjekk at du er med på et lag (eller deltar individuelt).\n• Bruker du klokke, Apple Watch eller Strava: koble OpenAthlete-kontoen din i appen.\n\nAppen: ${url}${contact}`,
      start: `Emne: ${campaign.name} er i gang!\n\nHei!\n\nI dag starter ${campaign.name}, og alle aktiviteter frem til og med ${end} teller. Du får 1 poeng per aktive minutt, opptil ${campaign.weekly_points_cap} poeng per uke.\n\nFølg med på resultatlistene og registrer manuelle økter her: ${url}\n\nKjenner du noen som vil være med? Påmeldingen er fortsatt åpen.${contact}`,
      end: `Emne: ${campaign.name} er avsluttet – takk for innsatsen!\n\nHei!\n\n${campaign.name} ble avsluttet ${end}. Har du glemt å registrere en økt fra perioden, kan du gjøre det til og med ${formatDate(campaign.manual_registration_until)}. Deretter er resultatlistene endelige.\n\nSe resultatene: ${url}\n\nAktivitetsdataene slettes etter aksjonen, slik det står i samtykket.${contact}`
    };
    elements["admin-email-template"].value = templates[elements["admin-email-kind"].value];
  }

  async function saveCampaign(event) {
    event.preventDefault();
    clearNotice();
    const form = event.currentTarget;
    setBusy(form, true);
    try {
      const { data, error } = await supabase.rpc("admin_update_campaign", {
        p_name: elements["admin-name"].value.trim(),
        p_start_date: elements["admin-start"].value,
        p_end_date: elements["admin-end"].value,
        p_contact_email: elements["admin-contact"].value.trim(),
        p_team_capacity: Number(elements["admin-capacity"].value),
        p_late_registration_days: Number(elements["admin-late-days"].value),
        p_weekly_points_cap: Number(elements["admin-points-cap"].value)
      });
      if (error) throw error;
      campaign = data;
      renderCampaign();
      await Promise.all([loadTeams(), loadMyActivities(), loadLeaderboard(), loadParticipants()]);
      showNotice("Innstillingene for aksjonen er lagret.", false);
    } catch (error) {
      showNotice(describeError(error), true);
    } finally {
      setBusy(form, false);
    }
  }

  async function copyEmails() {
    const addresses = participants.map((participant) => participant.email).join("; ");
    try {
      await navigator.clipboard.writeText(addresses);
      showNotice(`${participants.length} e-postadresser er kopiert. Lim dem inn i Bcc-feltet.`, false);
    } catch {
      elements["admin-email-template"].value = addresses;
      showNotice("Kunne ikke kopiere automatisk. Adressene vises i tekstfeltet.", true);
    }
  }

  function csvCell(value) {
    const text = value === null || value === undefined ? "" : String(value);
    // Prefix formula characters so the file is safe to open in Excel.
    const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  }

  function downloadCsv() {
    const methodNames = { watch: "Klokke", strava: "Strava/Wahoo", manual: "Manuell" };
    const lines = [["Navn", "E-post", "Lag", "Registreringsmåte", "OpenAthlete koblet", "Påmeldt"]];
    for (const participant of participants) {
      lines.push([
        participant.full_name,
        participant.email,
        participant.team_name || "Individuell",
        methodNames[participant.activity_method] || participant.activity_method,
        participant.openathlete_connected ? "Ja" : "Nei",
        new Date(participant.registered_at).toLocaleDateString("nb-NO")
      ]);
    }
    const csv = "\uFEFF" + lines.map((line) => line.map(csvCell).join(";")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = "aktivitetsaksjonen-deltakere.csv";
    link.click();
    URL.revokeObjectURL(link.href);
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
      const wasEditing = editingRegistration;
      editingRegistration = false;
      elements["new-team-name"].value = "";
      await loadProfile(currentUser);
      showNotice(wasEditing ? "Endringene er lagret." : "Påmeldingen er registrert.", false);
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

  async function functionErrorMessage(error) {
    if (error && error.context && typeof error.context.json === "function") {
      try {
        const body = await error.context.json();
        if (body && body.error) return body.error;
      } catch {
        // Fall back to the generic message below.
      }
    }
    return describeError(error);
  }

  async function importActivity(event) {
    event.preventDefault();
    clearNotice();
    const form = event.currentTarget;
    setBusy(form, true);
    try {
      const distance = elements["activity-distance"].value;
      const elevation = elements["activity-elevation"].value;
      const date = elements["activity-date"].value;
      const time = elements["activity-time"].value || "12:00";
      const fingerprint = [elements["activity-sport"].value, date, time, elements["activity-duration"].value, distance, elevation].join("|");
      if (fingerprint !== pendingActivityFingerprint) {
        pendingActivityFingerprint = fingerprint;
        pendingActivityKey = crypto.randomUUID();
      }
      // The date and time are entered in the participant's local time zone.
      const startedAt = new Date(`${date}T${time}`);
      if (Number.isNaN(startedAt.getTime())) throw new Error("Ugyldig dato eller starttid.");
      const payload = {
        idempotency_key: pendingActivityKey,
        sport: elements["activity-sport"].value,
        date,
        started_at: startedAt.toISOString(),
        duration_minutes: Number(elements["activity-duration"].value),
        distance_meters: distance === "" ? null : Math.round(Number(distance) * 1000),
        elevation_meters: elevation === "" ? null : Number(elevation)
      };
      const { error } = await supabase.functions.invoke("upload-tcx", { body: payload });
      if (error) throw new Error(await functionErrorMessage(error));
      rememberSport(payload.sport);
      form.reset();
      sportChosen = false;
      pendingActivityFingerprint = null;
      pendingActivityKey = null;
      renderSportOptions();
      setActivityDefaults(true);
      renderManualAvailability();
      showNotice("Økten er registrert og lastet opp til OpenAthlete.", false);
      try {
        await Promise.all([loadMyActivities(), loadLeaderboard()]);
      } catch (error) {
        showNotice(`Økten er registrert, men listene kunne ikke oppdateres: ${describeError(error)}`, true);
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

  async function showSession(session) {
    if (!session) {
      profile = null;
      currentUser = null;
      reveal("auth-panel");
      return;
    }
    await loadProfile(session.user);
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
    elements["login-form"].addEventListener("submit", sendMagicLink);
    elements["registration-form"].addEventListener("submit", register);
    elements["registration-form"].addEventListener("change", updateRegistrationFields);
    elements["registration-cancel"].addEventListener("click", () => {
      editingRegistration = false;
      clearNotice();
      reveal("dashboard");
    });
    elements["edit-registration"].addEventListener("click", () => showRegistration(true));
    elements["activity-form"].addEventListener("submit", importActivity);
    elements["activity-sport"].addEventListener("change", () => { sportChosen = true; });
    elements["activity-date"].addEventListener("input", () => { activityTimeEdited = true; });
    elements["activity-time"].addEventListener("input", () => { activityTimeEdited = true; });
    // Keep the suggested time current when the page has been open for a while.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && !activityTimeEdited && manualRegistrationOpen()) setActivityDefaults(true);
    });
    renderSportOptions();
    elements["connect-openathlete"].addEventListener("click", connectOpenAthlete);
    elements["sign-out"].addEventListener("click", signOut);
    elements["sign-out-registration"].addEventListener("click", signOut);
    elements["leaderboard-sort"].addEventListener("change", renderLeaderboard);
    elements["show-individual"].addEventListener("click", () => setLeaderboardMode("individual"));
    elements["show-teams"].addEventListener("click", () => setLeaderboardMode("teams"));
    elements["campaign-form"].addEventListener("submit", saveCampaign);
    elements["campaign-form"].addEventListener("input", updateAdminLength);
    elements["admin-copy-emails"].addEventListener("click", copyEmails);
    elements["admin-download-csv"].addEventListener("click", downloadCsv);
    elements["admin-email-kind"].addEventListener("change", renderEmailTemplate);

    await loadCampaign();

    supabase.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") return;
      window.setTimeout(() => {
        showSession(session).catch((error) => showNotice(describeError(error), true));
      }, 0);
    });

    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    await showSession(data.session);
  }

  window.addEventListener("DOMContentLoaded", () => {
    start().catch((error) => {
      reveal(configured ? "auth-panel" : "configuration-warning");
      showNotice(describeError(error), true);
    });
  });
})();
