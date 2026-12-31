// Activity types follow OpenAthlete's sport list (the same set as Strava's sport types).
// Multisport types are left out because the TCX import refuses them.
// Keep the codes in sync with src/supabase/functions/_shared/sports.ts.
window.ACTIVITY_SPORTS = (() => {
  const groups = [
    ["Løp og gange", [
      ["WALK", "Gange / tur"], ["RUNNING", "Løping"], ["TRAIL_RUNNING", "Terrengløp"], ["HIKING", "Fottur / fjelltur"],
      ["VIRTUAL_RUN", "Tredemølle"], ["STAIR_STEPPER", "Trappemaskin"], ["SNOWSHOE", "Truger"], ["WHEELCHAIR", "Rullestol"]
    ]],
    ["Sykkel", [
      ["CYCLING", "Sykling"], ["E_BIKE_RIDE", "Elsykkel"], ["MOUNTAIN_BIKE_RIDE", "Terrengsykling"],
      ["E_MOUNTAIN_BIKE_RIDE", "Elektrisk terrengsykkel"], ["GRAVEL_RIDE", "Grussykling"], ["VIRTUAL_RIDE", "Spinning / sykkelrulle"],
      ["HANDCYCLE", "Håndsykkel"], ["VELOMOBILE", "Velomobil"]
    ]],
    ["Ski og vinter", [
      ["NORDIC_SKI", "Langrenn"], ["ROLLER_SKI", "Rulleski"], ["ALPINE_SKI", "Alpint"], ["BACKCOUNTRY_SKI", "Topptur / fjellski"],
      ["SNOWBOARD", "Snøbrett"], ["ICE_SKATE", "Skøyter"]
    ]],
    ["Vann og padling", [
      ["SWIMMING", "Svømming"], ["ROWING", "Roing"], ["VIRTUAL_ROW", "Romaskin"], ["KAYAKING", "Kajakk"], ["CANOEING", "Kano"],
      ["STAND_UP_PADDLING", "SUP / padlebrett"], ["SURFING", "Surfing"], ["WINDSURF", "Brettseiling"], ["KITESURF", "Kitesurfing"],
      ["SAIL", "Seiling"]
    ]],
    ["Styrke og trening", [
      ["WEIGHT_TRAINING", "Styrketrening"], ["STRENGTH", "Funksjonell styrke"], ["HIGH_INTENSITY_INTERVAL_TRAINING", "Intervalltrening (HIIT)"],
      ["WORKOUT", "Gruppetime / trening"], ["CROSSFIT", "Crossfit"], ["ELLIPTICAL", "Ellipsemaskin"], ["YOGA", "Yoga"],
      ["PILATES", "Pilates"], ["MOBILITY", "Tøying / mobilitet"], ["ROCK_CLIMBING", "Klatring"], ["MARTIAL_ARTS", "Kampsport"]
    ]],
    ["Ballspill og racket", [
      ["SOCCER", "Fotball"], ["TENNIS", "Tennis"], ["BADMINTON", "Badminton"], ["SQUASH", "Squash"], ["TABLE_TENNIS", "Bordtennis"],
      ["PICKLEBALL", "Pickleball"], ["RACQUETBALL", "Racquetball"], ["GOLF", "Golf"]
    ]],
    ["Annet", [
      ["INLINE_SKATE", "Rulleskøyter"], ["SKATEBOARD", "Rullebrett"], ["OTHER", "Annen aktivitet"]
    ]]
  ];
  const labels = {};
  for (const [, sports] of groups) for (const [code, label] of sports) labels[code] = label;
  // Values used by earlier versions of the app and lower-case values from other sources.
  const aliases = { Running: "RUNNING", Walking: "WALK", Biking: "CYCLING", Other: "OTHER", running: "RUNNING", walking: "WALK", cycling: "CYCLING", biking: "CYCLING", swimming: "SWIMMING" };
  const normalize = (value) => {
    if (!value) return null;
    if (labels[value]) return value;
    if (aliases[value]) return aliases[value];
    const upper = String(value).toUpperCase();
    return labels[upper] ? upper : null;
  };
  return {
    groups,
    defaults: ["WALK", "RUNNING", "CYCLING", "WEIGHT_TRAINING", "HIKING", "NORDIC_SKI"],
    normalize,
    label: (value) => {
      const code = normalize(value);
      if (value === "Other") return "Styrke / annet";
      return code ? labels[code] : null;
    }
  };
})();
