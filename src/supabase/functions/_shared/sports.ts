// Activity types follow OpenAthlete's sport list. Keep the codes in sync with src/frontend/sports.js.
export const SPORT_LABELS: Record<string, string> = {
  WALK: "gange / tur", RUNNING: "løping", TRAIL_RUNNING: "terrengløp", HIKING: "fottur / fjelltur", VIRTUAL_RUN: "tredemølle",
  STAIR_STEPPER: "trappemaskin", SNOWSHOE: "truger", WHEELCHAIR: "rullestol",
  CYCLING: "sykling", E_BIKE_RIDE: "elsykkel", MOUNTAIN_BIKE_RIDE: "terrengsykling", E_MOUNTAIN_BIKE_RIDE: "elektrisk terrengsykkel",
  GRAVEL_RIDE: "grussykling", VIRTUAL_RIDE: "spinning / sykkelrulle", HANDCYCLE: "håndsykkel", VELOMOBILE: "velomobil",
  NORDIC_SKI: "langrenn", ROLLER_SKI: "rulleski", ALPINE_SKI: "alpint", BACKCOUNTRY_SKI: "topptur / fjellski", SNOWBOARD: "snøbrett",
  ICE_SKATE: "skøyter",
  SWIMMING: "svømming", ROWING: "roing", VIRTUAL_ROW: "romaskin", KAYAKING: "kajakk", CANOEING: "kano", STAND_UP_PADDLING: "SUP / padlebrett",
  SURFING: "surfing", WINDSURF: "brettseiling", KITESURF: "kitesurfing", SAIL: "seiling",
  WEIGHT_TRAINING: "styrketrening", STRENGTH: "funksjonell styrke", HIGH_INTENSITY_INTERVAL_TRAINING: "intervalltrening (HIIT)",
  WORKOUT: "gruppetime / trening", CROSSFIT: "crossfit", ELLIPTICAL: "ellipsemaskin", YOGA: "yoga", PILATES: "pilates",
  MOBILITY: "tøying / mobilitet", ROCK_CLIMBING: "klatring", MARTIAL_ARTS: "kampsport",
  SOCCER: "fotball", TENNIS: "tennis", BADMINTON: "badminton", SQUASH: "squash", TABLE_TENNIS: "bordtennis", PICKLEBALL: "pickleball",
  RACQUETBALL: "racquetball", GOLF: "golf",
  INLINE_SKATE: "rulleskøyter", SKATEBOARD: "rullebrett", OTHER: "annen aktivitet",
};

// Values sent by earlier versions of the web app.
const LEGACY_SPORTS: Record<string, string> = { Running: "RUNNING", Walking: "WALK", Biking: "CYCLING", Other: "OTHER" };

const TCX_RUNNING = new Set(["RUNNING", "TRAIL_RUNNING", "VIRTUAL_RUN"]);
const TCX_BIKING = new Set(["CYCLING", "E_BIKE_RIDE", "MOUNTAIN_BIKE_RIDE", "E_MOUNTAIN_BIKE_RIDE", "GRAVEL_RIDE", "VIRTUAL_RIDE", "HANDCYCLE", "VELOMOBILE"]);

export function normalizeSport(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = LEGACY_SPORTS[value] ?? value;
  return Object.hasOwn(SPORT_LABELS, code) ? code : null;
}

// TCX only knows Running, Biking and Other; OpenAthlete gets the exact sport in the import's sport field.
export function tcxSport(code: string): "Running" | "Biking" | "Other" {
  if (TCX_RUNNING.has(code)) return "Running";
  if (TCX_BIKING.has(code)) return "Biking";
  return "Other";
}
