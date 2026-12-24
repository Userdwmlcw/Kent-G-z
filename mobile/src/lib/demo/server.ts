/**
 * ÇEVRİMDIŞI DEMO SUNUCUSU
 *
 * Uygulama "Çevrimdışı demo" modundayken API çağrıları ağa gitmez, bu modül tarafından cihaz içinde
 * yanıtlanır. Başlangıç verisi (fixture.json) gerçek backend'in Erzurum seed verisinden alınmış bir
 * anlık görüntüdür; tarihler açılışta "şimdi"ye kaydırılır. İş kuralları backend ile aynıdır:
 *  - 50 m (kategoriye göre) kümeleme: aynı noktadaki ikinci bildirim mevcut kayda eklenir
 *  - Akıllı ön değerlendirme (triage.ts — aynı sözlük ve puanlama)
 *  - Saha öncelikli ekip sıralaması: skor = yol km + 1,5 × açık iş + (işteyse 1) + (sahada değilse 3)
 *  - Konteyner doluluğu zamanla artar; eşik aşılınca toplama görevi otomatik açılıp en uygun ekibe atanır
 *  - Drone tespiti onaylanınca iş kaydına dönüşür ve önerilen ekibe gider
 * Veriler bellektedir; uygulama yeniden açıldığında demo başlangıç durumuna döner.
 */
import { ApiError } from "../errors";
import { STATUS_LABEL } from "../style";
import type {
  AppNotification,
  Category,
  ContainerState,
  ContainerSummary,
  CreateReportResult,
  DroneDetectionItem,
  DroneItem,
  FieldStatus,
  FieldTask,
  IssueDetail,
  IssueListItem,
  IssueStatus,
  MobilityImpact,
  MyReport,
  ReportChannel,
  ResolutionAction,
  SessionUser,
  StaffReportResult,
  TeamDutyStatus,
  TeamItem,
  TeamSuggestion,
  TrackResult,
  TriageAnalysis,
  UserRole,
  WasteOverview,
  WorkOrderResult,
} from "../types";
import { DEMO_PASSWORD, FIELD_ACCOUNTS } from "../demo-accounts";
import raw from "./fixture.json";
import { hashPassword } from "./hash";
import { jaccard, levelOf, stems, triage } from "./triage";

// ── Yardımcılar ───────────────────────────────────────────────────

export { DEMO_PASSWORD };
const ROAD_FACTOR = 1.35;
const AVG_SPEED_KMH = 25;
const LOCATION_TTL_MIN = 45;
const NEARBY_RADIUS_KM = 3;
const OPEN: IssueStatus[] = ["NEW", "VERIFIED", "ASSIGNED", "IN_PROGRESS", "ON_HOLD", "REOPENED"];
const isOpen = (s: IssueStatus) => OPEN.includes(s);
const iso = (ms = Date.now()) => new Date(ms).toISOString();
const uid = () => `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const round1 = (v: number) => Math.round(v * 10) / 10;

function haversineM(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
function trackingCode(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return `KG-${String(new Date().getFullYear()).slice(2)}-${s}`;
}

function geo(latitude: number, longitude: number): IssueDetail["geo"] {
  const fmt = (v: number, pos: string, neg: string) => {
    const a = Math.abs(v);
    const d = Math.floor(a);
    const m = Math.floor((a - d) * 60);
    const s = ((a - d - m / 60) * 3600).toFixed(1);
    return `${d}°${m}'${s}"${v >= 0 ? pos : neg}`;
  };
  const q = `${latitude.toFixed(6)}%2C${longitude.toFixed(6)}`;
  return {
    latitude,
    longitude,
    decimal: `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`,
    dms: `${fmt(latitude, "N", "S")} ${fmt(longitude, "E", "W")}`,
    googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${q}`,
    directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${q}&travelmode=driving`,
  };
}

/** Anlık görüntüdeki tüm tarihleri, dışa aktarım anı "şimdi" olacak şekilde kaydırır */
function shiftDates<T>(value: T, delta: number): T {
  const re = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return re.test(v) ? iso(Date.parse(v) + delta) : v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}

// ── Durum ─────────────────────────────────────────────────────────

interface Fixture {
  exportedAt: string;
  categories: Category[];
  details: Record<string, IssueDetail>;
  teams: TeamItem[];
  waste: WasteOverview;
  containers: ContainerSummary[];
  drones: DroneItem[];
  detections: (DroneDetectionItem & { bbox?: unknown; modelVersion?: string })[];
  fieldStatus: FieldStatus;
  myReports: MyReport[];
  users: Record<"op" | "fa" | "ci", SessionUser & { teamMemberships?: { isLead: boolean; team: { id: string; name: string } }[] }>;
  notifications: Record<"op" | "fa" | "ci", AppNotification[]>;
  baseWeights: Record<string, number>;
  neighbourhoods: { name: string; latitude: number; longitude: number }[];
  criticalFacilities: { name: string; latitude: number; longitude: number }[];
}

interface Account {
  user: SessionUser;
  /** Hazır demo hesaplarında düz şifre; kayıt olan kullanıcılarda boş (özet kullanılır) */
  password: string;
  /** Kayıt olan kullanıcı: tuzlanmış SHA-256 özeti */
  passwordHash?: string;
  salt?: string;
  teamId: string | null;
  reports: MyReport[];
  notifications: AppNotification[];
}

interface State {
  loadedAt: number;
  categories: Category[];
  issues: Map<string, IssueDetail>;
  teams: TeamItem[];
  containers: (ContainerSummary & { baseFill: number })[];
  hotspots: WasteOverview["hotspots"];
  litter: { reports60d: number; open: number };
  drones: DroneItem[];
  detections: DroneDetectionItem[];
  accounts: Map<string, Account>;
  emptiedAt: number[];
  responseMinutes: number[];
  fx: Fixture;
}

let state: State | null = null;

/** Kayıt olan kullanıcının cihazda kalıcı saklanan kaydı (şifre yalnızca tuzlanmış özet olarak) */
export interface StoredAccount {
  user: SessionUser;
  passwordHash: string;
  salt: string;
}

/**
 * Kayıtlı hesapların kalıcı deposu. Uygulama tarafı (api.ts) cihazın güvenli deposunu bağlar; testlerde
 * bellekte bir depo kullanılabilir. Bağlanmazsa hesaplar yalnızca uygulama açıkken yaşar.
 */
export interface AccountPersistence {
  load: () => StoredAccount[];
  save: (accounts: StoredAccount[]) => void;
}
let persistence: AccountPersistence | null = null;

export function setAccountPersistence(p: AccountPersistence | null): void {
  persistence = p;
  state = null;
}

function persistAccounts(): void {
  if (!persistence || !state) return;
  const list: StoredAccount[] = [];
  for (const a of state.accounts.values()) if (a.passwordHash && a.salt) list.push({ user: a.user, passwordHash: a.passwordHash, salt: a.salt });
  persistence.save(list);
}

/**
 * Demo başlangıcı. Varsayılan "temiz": geçmiş sorun kayıtları, vatandaş bildirimleri ve bildirim
 * mesajları yoktur — sunumda yapılan her bildirim sıfırdan izlenir. `samples: true` ile Erzurum seed
 * verisinin geçmiş kayıtları ve birimlere örnek işler yüklenir (harita ve analiz için).
 */
let options = { samples: false };

export function configureDemo(next: { samples: boolean }): void {
  if (next.samples !== options.samples) state = null;
  options = { ...next };
}

export const demoHasSamples = (): boolean => options.samples;

const FIELD_NAMES = ["Hasan Yıldız", "Emre Kaya", "Murat Demir", "Oğuz Arslan", "Serkan Aydın", "Burak Çelik", "Kemal Şahin", "Tolga Özdemir", "Yusuf Kılıç", "Cem Aksoy", "Fatih Erdem", "Ramazan Polat", "İsmail Kurt", "Volkan Taş", "Erkan Bulut"];

/**
 * Anlık görüntüde açık işi olmayan birimler (ör. Su Arıza) için örnek işler: her saha ekranı sunumda dolu
 * görünür. Biri ("rögar kapağı açık") bilerek atanmamış bırakılır: merkez operatörü ESKİ ekibini önerilen
 * ekip olarak görür ve atar.
 */
const SAMPLE_WORK: { code: string; team: string | null; latitude: number; longitude: number; text: string; hoursAgo: number; start?: boolean }[] = [
  { code: "INFRA.WATER_LEAK", team: "Su Arıza Ekibi", latitude: 39.8934, longitude: 41.2531, text: "Ana cadde üzerinde su borusu patladı, yola su fışkırıyor", hoursAgo: 2 },
  { code: "INFRA.WATER_LEAK", team: "Su Arıza Ekibi", latitude: 39.9172, longitude: 41.2571, text: "Kaldırımdan günlerdir su sızıyor, buzlanma başladı", hoursAgo: 19, start: true },
  { code: "INFRA.STORM_DRAIN", team: "Kanal Açma Ekibi", latitude: 39.9098, longitude: 41.2806, text: "Yağmur suyu ızgarası tıkalı, köşede su birikiyor", hoursAgo: 5 },
  { code: "INFRA.MANHOLE", team: null, latitude: 39.9016, longitude: 41.2838, text: "Okul önündeki rögar kapağı açık, çocuklar düşebilir", hoursAgo: 1 },
  { code: "ROAD.POTHOLE", team: "Asfalt Ekibi 1", latitude: 39.9112, longitude: 41.2655, text: "Kavşakta derin çukur, araçlar lastik patlatıyor", hoursAgo: 8 },
  { code: "ROAD.SIDEWALK", team: "Kaldırım ve Parke Ekibi", latitude: 39.8962, longitude: 41.2875, text: "Parke taşları sökülmüş, yaşlılar yürümekte zorlanıyor", hoursAgo: 26 },
  { code: "WEATHER.ICE", team: "Tuzlama Ekibi", latitude: 39.8881, longitude: 41.2712, text: "Yokuşta buzlanma var, araçlar kayıyor, tuzlama gerekli", hoursAgo: 3 },
  { code: "PARK.PLAYGROUND", team: "Ağaç Bakım Ekibi", latitude: 39.9202, longitude: 41.2244, text: "Parktaki salıncak zinciri kopmuş", hoursAgo: 30 },
];

function seedSampleWork(): void {
  const s = st();
  for (const w of SAMPLE_WORK) {
    const category = s.categories.find((c) => c.code === w.code);
    if (!category) continue;
    const { issue, outcome } = createOrMerge({ category, latitude: w.latitude, longitude: w.longitude, description: w.text, channel: "PWA", citizenUrgency: 2, mobility: null, photos: [], by: null });
    if (outcome !== "CREATED") continue;
    const t0 = Date.now() - w.hoursAgo * 3_600_000;
    issue.firstReportedAt = issue.lastReportedAt = issue.updatedAt = iso(t0);
    const report = issue.reports[0];
    if (report) report.createdAt = iso(t0);
    const first = issue.history[0];
    if (first) first.at = iso(t0);
    if (issue.slaResolveDue) issue.slaResolveDue = iso(Date.parse(issue.slaResolveDue) - w.hoursAgo * 3_600_000);
    const team = w.team ? s.teams.find((t) => t.name === w.team) : null;
    if (!team) continue;
    issue.assignedTeam = { id: team.id, name: team.name };
    issue.assignedAt = iso(t0 + 20 * 60_000);
    history(issue, "ASSIGNED", "OPERATOR", `${team.name} ekibine atandı`);
    const h = issue.history.at(-1);
    if (h) h.at = issue.assignedAt;
    if (w.start) {
      issue.startedAt = iso(t0 + 90 * 60_000);
      history(issue, "IN_PROGRESS", "FIELD_AGENT", "Ekip çalışmaya başladı");
      const h2 = issue.history.at(-1);
      if (h2) h2.at = issue.startedAt;
    }
    for (const a of s.accounts.values())
      if (a.teamId === team.id)
        a.notifications.unshift({ id: uid(), type: "WORK_ORDER_ASSIGNED", title: "Yeni iş emri", body: `${issue.trackingCode} · ${issue.title}`, payload: { issueId: issue.id }, readAt: null, createdAt: issue.assignedAt });
  }
}

function init(): State {
  const fx0 = raw as unknown as Fixture;
  const fx = shiftDates(fx0, Date.now() - Date.parse(fx0.exportedAt));
  const samples = options.samples;
  const issues = new Map(samples ? Object.values(fx.details).map((d) => [d.id, { ...d, attachments: [] }]) : []);
  const notes = (list: AppNotification[]) => (samples ? list : []);
  const u = fx.users;
  const strip = (x: Fixture["users"]["op"]): SessionUser => ({ id: x.id, fullName: x.fullName, email: x.email, role: x.role, department: x.department });
  const accounts = new Map<string, Account>();
  const add = (user: SessionUser, teamId: string | null, reports: MyReport[], notifications: AppNotification[]) =>
    accounts.set(user.email, { user, password: DEMO_PASSWORD, teamId, reports, notifications });
  add(strip(u.op), null, [], notes(fx.notifications.op));
  add(strip(u.fa), u.fa.teamMemberships?.[0]?.team.id ?? null, [], notes(fx.notifications.fa));
  add(strip(u.ci), null, samples ? fx.myReports : [], notes(fx.notifications.ci));
  // Her birimin saha ekibi için bir saha personeli hesabı (backend seed'iyle aynı e-postalar)
  FIELD_ACCOUNTS.forEach((f, k) => {
    if (accounts.has(f.email)) return;
    const team = fx.teams.find((t) => t.name === f.team);
    if (!team) return;
    const fullName = FIELD_NAMES[k % FIELD_NAMES.length] ?? "Saha Personeli";
    add({ id: `demo-field-${k}`, fullName, email: f.email, role: "FIELD_AGENT", department: { id: team.department.id, name: team.department.name } }, team.id, [], []);
  });
  // Daha önce kayıt olmuş kullanıcılar (uygulama kapatılıp açılsa ya da demo sıfırlansa da kalır)
  let stored: StoredAccount[] = [];
  try {
    stored = persistence?.load() ?? [];
  } catch {
    stored = [];
  }
  for (const r of stored) {
    if (!r?.user?.email || accounts.has(r.user.email)) continue;
    accounts.set(r.user.email, { user: r.user, password: "", passwordHash: r.passwordHash, salt: r.salt, teamId: null, reports: [], notifications: [] });
  }
  add({ id: "demo-analyst", fullName: "Zeynep Aydın", email: "analist@kentgoz.test", role: "ANALYST", department: null }, null, [], notes(fx.notifications.op).map((n) => ({ ...n, readAt: n.createdAt })));
  const s: State = {
    loadedAt: Date.now(),
    categories: fx.categories,
    issues,
    teams: fx.teams,
    // Temiz başlangıçta açık toplama görevi yoktur; dolu konteynerler eşiğin biraz altından başlar ve
    // sunum sırasında (hızlandırılmış sensör) dolup otomatik görev açar
    containers: fx.containers.map((c) => {
      if (samples) return { ...c, baseFill: c.fillPercent };
      const fill = c.state === "OFFLINE" ? c.fillPercent : Math.min(c.fillPercent, c.fullThreshold - 4);
      return { ...c, fillPercent: fill, baseFill: fill, activeIssue: null, state: c.state === "OFFLINE" ? c.state : fill >= c.nearFullThreshold ? "NEAR_FULL" : "OK" };
    }),
    hotspots: fx.waste.hotspots,
    litter: { reports60d: fx.waste.kpis.litterReports60d, open: fx.waste.kpis.openLitterReports },
    drones: fx.drones,
    detections: fx.detections.filter((d) => samples || d.status === "PENDING_REVIEW").map(({ bbox: _b, modelVersion: _m, ...d }) => d),
    accounts,
    emptiedAt: [],
    responseMinutes: [],
    fx,
  };
  return s;
}

function st(): State {
  if (!state) {
    state = init();
    if (options.samples) seedSampleWork();
  }
  return state;
}

/** Demo verisini başlangıç durumuna döndürür */
export function resetDemo(): void {
  state = null;
}

// ── Kimlik ────────────────────────────────────────────────────────

export function demoLogin(email: string, password: string): SessionUser {
  const a = st().accounts.get(email.trim().toLowerCase());
  const valid = a ? (a.passwordHash && a.salt ? hashPassword(password, a.salt) === a.passwordHash : a.password !== "" && a.password === password) : false;
  if (!a || !valid) throw new ApiError(401, "INVALID_CREDENTIALS", "E-posta veya şifre hatalı. Demo hesaplarda şifre: KentGoz!2026");
  return a.user;
}

export function demoRegister(input: { fullName: string; email: string; password: string }): SessionUser {
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(422, "VALIDATION", "Geçerli bir e-posta adresi girin.");
  if (input.fullName.trim().length < 3) throw new ApiError(422, "VALIDATION", "Ad soyad en az 3 karakter olmalı.");
  if (input.password.length < 10 || !/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(input.password) || !/\d/.test(input.password))
    throw new ApiError(422, "WEAK_PASSWORD", "Şifre en az 10 karakter olmalı, harf ve rakam içermeli.");
  if (st().accounts.has(email)) throw new ApiError(409, "EMAIL_TAKEN", "Bu e-posta ile kayıtlı bir hesap var.");
  const user: SessionUser = { id: uid(), fullName: input.fullName.trim(), email, role: "CITIZEN", department: null };
  const salt = uid();
  st().accounts.set(email, { user, password: "", passwordHash: hashPassword(input.password, salt), salt, teamId: null, reports: [], notifications: [] });
  persistAccounts();
  return user;
}

/** Oturumdaki kullanıcının hesabı (uygulama yeniden açıldıysa ve hesap demo kaydıysa yeniden oluşturulur) */
function account(user: SessionUser | null): Account {
  if (!user) throw new ApiError(401, "UNAUTHORIZED", "Oturum açmanız gerekiyor.");
  const s = st();
  let a = s.accounts.get(user.email);
  if (!a) {
    a = { user, password: "", teamId: null, reports: [], notifications: [] };
    s.accounts.set(user.email, a);
  }
  return a;
}

function requireRole(a: Account, roles: UserRole[]): void {
  if (!roles.includes(a.user.role)) throw new ApiError(403, "FORBIDDEN", "Bu işlem için yetkiniz yok.");
}
const DISPATCH: UserRole[] = ["OPERATOR", "DEPT_MANAGER", "ADMIN"];
const STAFF: UserRole[] = ["OPERATOR", "DEPT_MANAGER", "ADMIN", "ANALYST"];

function notify(match: (a: Account) => boolean, n: Omit<AppNotification, "id" | "readAt" | "createdAt">): number {
  let count = 0;
  for (const a of st().accounts.values()) {
    if (!match(a)) continue;
    a.notifications.unshift({ ...n, id: uid(), readAt: null, createdAt: iso() });
    count++;
  }
  return count;
}

// ── Ekipler ve sevk ───────────────────────────────────────────────

function openTaskCount(teamId: string): number {
  let n = 0;
  for (const i of st().issues.values()) if (isOpen(i.status) && i.assignedTeam?.id === teamId) n++;
  return n;
}

function inField(t: TeamItem): boolean {
  return (
    t.dutyStatus !== "OFF_DUTY" &&
    !!t.location?.updatedAt &&
    Date.now() - Date.parse(t.location.updatedAt) <= LOCATION_TTL_MIN * 60_000
  );
}

function liveTeam(t: TeamItem): TeamItem {
  return { ...t, isInField: inField(t), openTaskCount: openTaskCount(t.id) };
}

function departmentName(id: string): string {
  return st().teams.find((t) => t.department.id === id)?.department.name ?? "İlgili birim";
}

export function rankTeams(departmentId: string, point: { latitude: number; longitude: number }): TeamSuggestion[] {
  const out: TeamSuggestion[] = st()
    .teams.filter((t) => t.department.id === departmentId)
    .map((t) => {
      const field = inField(t);
      const open = openTaskCount(t.id);
      const fieldKm = field && t.location ? (haversineM(t.location, point) / 1000) * ROAD_FACTOR : null;
      const baseKm = t.base ? (haversineM(t.base, point) / 1000) * ROAD_FACTOR : null;
      const dist = fieldKm ?? baseKm;
      const source = fieldKm !== null ? "FIELD" : baseKm !== null ? "BASE" : "UNKNOWN";
      const reasons = [source === "FIELD" ? `Sahada, ~${round1(fieldKm ?? 0)} km uzaklıkta` : source === "BASE" ? "Şantiyeden çıkış gerekir" : "Konum bilgisi yok"];
      if (t.dutyStatus === "ON_TASK") reasons.push("Şu an başka bir işte");
      reasons.push(open ? `${open} açık işi var` : "Bekleyen işi yok");
      const score = (dist ?? 50) + 1.5 * open + (t.dutyStatus === "ON_TASK" ? 1 : 0) + (field ? 0 : 3);
      return {
        team: { id: t.id, name: t.name, department: { id: t.department.id, name: t.department.name }, vehicleCode: t.vehicleCode },
        dutyStatus: t.dutyStatus,
        isInField: field,
        source,
        location: t.location
          ? { latitude: t.location.latitude, longitude: t.location.longitude, updatedAt: t.location.updatedAt, ageMinutes: t.location.updatedAt ? Math.round((Date.now() - Date.parse(t.location.updatedAt)) / 60_000) : null }
          : null,
        distanceKm: dist !== null ? round1(dist) : null,
        etaMinutes: dist !== null ? Math.max(1, Math.round((dist / AVG_SPEED_KMH) * 60)) : null,
        openTaskCount: open,
        score: round1(score),
        recommended: false,
        reasons,
      } satisfies TeamSuggestion;
    })
    .sort((a, b) => a.score - b.score);
  if (out[0]) out[0].recommended = true;
  return out;
}

// ── Sorun kayıtları ───────────────────────────────────────────────

function history(i: IssueDetail, to: IssueStatus, role: UserRole | null, note: string | null = null): void {
  i.history.push({ from: i.status, to, label: STATUS_LABEL[to], note, at: iso(), actorRole: role });
  i.status = to;
  i.statusLabel = STATUS_LABEL[to];
  i.version += 1;
  i.updatedAt = iso();
}

function refreshSla(i: IssueDetail): IssueDetail {
  i.slaBreached = isOpen(i.status) && !!i.slaResolveDue && Date.parse(i.slaResolveDue) < Date.now();
  return i;
}

function listed(i: IssueDetail): boolean {
  if (isOpen(i.status)) return true;
  return !!i.resolvedAt && Date.now() - Date.parse(i.resolvedAt) <= 3 * 86_400_000 && (i.status === "RESOLVED" || i.status === "CLOSED");
}

function nearestNeighbourhood(p: { latitude: number; longitude: number }): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const n of st().fx.neighbourhoods) {
    const d = haversineM(n, p);
    if (d < bestD) {
      bestD = d;
      best = n.name;
    }
  }
  return bestD < 4000 ? best : null;
}

const SLA_HOURS: Record<string, number> = { CRITICAL: 4, HIGH: 24, NORMAL: 72 };

interface NewReport {
  category: Category;
  latitude: number;
  longitude: number;
  description: string | null;
  channel: ReportChannel;
  citizenUrgency: number;
  mobility: MobilityImpact | null;
  photos: string[];
  by: Account | null;
}

function createOrMerge(r: NewReport): { issue: IssueDetail; outcome: "CREATED" | "MERGED"; mergeDistance: number | null; recurrence: CreateReportResult["recurrence"] } {
  const s = st();
  const tri = triage(r.description, { code: r.category.code, baseWeight: s.fx.baseWeights[r.category.code] ?? 5, winterOps: r.category.winterOps }, r.mobility);
  const aiSignals = tri.signals.map(({ label, kind, points }) => ({ label, kind, points }));
  const report: IssueDetail["reports"][number] = {
    id: uid(),
    createdAt: iso(),
    description: r.description,
    citizenUrgency: r.citizenUrgency,
    channel: r.channel,
    wasMerged: false,
    mergeDistanceM: null,
    camera: null,
    aiUrgency: tri.score,
    aiSignals,
  };
  const attachments = (source: ReportChannel) => r.photos.map((url) => ({ id: uid(), kind: "REPORT" as const, source, url, createdAt: iso() }));

  // 1) Kümeleme: aynı kategoride, yarıçap içinde açık kayıt varsa ona eklenir
  if (r.category.mergeEnabled) {
    let target: IssueDetail | null = null;
    let dist = Infinity;
    for (const i of s.issues.values()) {
      if (!isOpen(i.status) || i.category.code !== r.category.code) continue;
      const d = haversineM(i, r);
      if (d <= r.category.dedupRadiusM && d < dist) {
        target = i;
        dist = d;
      }
    }
    if (target) {
      report.wasMerged = true;
      report.mergeDistanceM = round1(dist);
      target.reports.unshift(report);
      target.reportCount += 1;
      target.supportCount += 1;
      target.lastReportedAt = iso();
      target.attachments.push(...attachments(r.channel));
      target.urgencyScore = Math.max(target.urgencyScore ?? 0, tri.score);
      target.priorityScore = Math.min(100, target.priorityScore + 4);
      if (tri.score >= 9 && target.urgency !== "CRITICAL") target.urgency = "CRITICAL";
      else if (tri.score >= 7 && target.urgency === "NORMAL") target.urgency = "HIGH";
      target.version += 1;
      return { issue: target, outcome: "MERGED", mergeDistance: dist, recurrence: null };
    }
  }

  // 2) Tekrarlama: aynı noktada yakın zamanda çözülmüş kayıt varsa yeni kayıt "tekrarlayan" olur
  let previous: IssueDetail | null = null;
  for (const i of s.issues.values()) {
    if (isOpen(i.status) || !i.resolvedAt || i.category.code !== r.category.code) continue;
    if (haversineM(i, r) <= Math.max(r.category.dedupRadiusM, 50) && (!previous || Date.parse(i.resolvedAt) > Date.parse(previous.resolvedAt ?? "0"))) previous = i;
  }

  const nearFacility = s.fx.criticalFacilities.some((f) => haversineM(f, r) <= 300);
  const urgency = tri.score >= 9 || (nearFacility && tri.score >= 7) ? "CRITICAL" : tri.score >= 7 || nearFacility ? "HIGH" : "NORMAL";
  const priorityScore = round1(Math.min(100, tri.score * 8 + (r.citizenUrgency - 1) * 5 + (nearFacility ? 10 : 0) + (previous ? 8 : 0)));
  const priority = priorityScore >= 75 ? "P1" : priorityScore >= 55 ? "P2" : priorityScore >= 35 ? "P3" : "P4";
  const hood = nearestNeighbourhood(r);
  const id = uid();
  const issue: IssueDetail = {
    id,
    trackingCode: trackingCode(),
    title: `${r.category.nameTr}${hood ? ` — ${hood}` : ""}`,
    status: "NEW",
    statusLabel: STATUS_LABEL.NEW,
    priority,
    priorityScore,
    urgency,
    lifecycle: previous ? "RECURRING" : "FIRST_TIME",
    recurrenceIndex: previous ? previous.recurrenceIndex + 1 : 0,
    mobilityImpact: r.category.winterOps ? (r.mobility ?? tri.detectedMobility) : null,
    originChannel: r.channel,
    urgencyScore: tri.score,
    latitude: r.latitude,
    longitude: r.longitude,
    category: { code: r.category.code, name: r.category.nameTr, group: r.category.group, color: r.category.color, icon: r.category.icon, winterOps: r.category.winterOps },
    neighbourhood: hood,
    reportCount: 1,
    supportCount: 0,
    firstReportedAt: iso(),
    lastReportedAt: iso(),
    resolvedAt: null,
    slaResolveDue: iso(Date.now() + (SLA_HOURS[urgency] ?? 72) * 3_600_000),
    slaBreached: false,
    nearCriticalFacility: nearFacility,
    assignedTeam: null,
    version: 1,
    updatedAt: iso(),
    description: r.description,
    addressText: null,
    resolutionNote: null,
    resolutionActions: [],
    assignedAt: null,
    startedAt: null,
    department: { id: r.category.defaultDepartmentId, name: departmentName(r.category.defaultDepartmentId) },
    weatherAlert: null,
    geo: geo(r.latitude, r.longitude),
    reports: [report],
    attachments: attachments(r.channel),
    history: [{ from: null, to: "NEW", label: STATUS_LABEL.NEW, note: null, at: iso(), actorRole: r.by?.user.role ?? null }],
    recurrenceChain: previous ? [{ id: previous.id, trackingCode: previous.trackingCode, firstReportedAt: previous.firstReportedAt, resolvedAt: previous.resolvedAt }] : [],
  };
  s.issues.set(id, issue);
  return { issue, outcome: "CREATED", mergeDistance: null, recurrence: previous ? { previousTrackingCode: previous.trackingCode, recurrenceIndex: issue.recurrenceIndex } : null };
}

function assignTeam(i: IssueDetail, teamId: string, actor: Account | null): WorkOrderResult {
  const team = st().teams.find((t) => t.id === teamId);
  if (!team) throw new ApiError(404, "NOT_FOUND", "Ekip bulunamadı.");
  if (team.department.id !== i.department.id) throw new ApiError(422, "WRONG_DEPARTMENT", "Bu ekip işin sorumlu biriminde değil.");
  i.assignedTeam = { id: team.id, name: team.name };
  i.assignedAt = iso();
  history(i, "ASSIGNED", actor?.user.role ?? null, `${team.name} ekibine atandı`);
  const staff = notify((a) => a.teamId === team.id, {
    type: "WORK_ORDER_ASSIGNED",
    title: "Yeni iş emri",
    body: `${i.trackingCode} · ${i.title}`,
    payload: { issueId: i.id, trackingCode: i.trackingCode },
  });
  const citizens = notifyReporters(i, "ISSUE_ASSIGNED", "Bildiriminiz ekibe iletildi", `${i.trackingCode} numaralı bildiriminiz ${team.name} ekibine atandı.`);
  return { action: "ASSIGN", issue: { id: i.id, trackingCode: i.trackingCode, status: i.status, version: i.version, assignedTeam: { name: team.name } }, notifiedCitizenCount: citizens, notifiedStaffCount: Math.max(staff, team.memberCount) };
}

function notifyReporters(i: IssueDetail, type: string, title: string, body: string): number {
  const citizenReports = i.reports.filter((r) => r.channel === "WEB" || r.channel === "PWA").length;
  notify((a) => a.reports.some((r) => r.issue.id === i.id), { type, title, body, payload: { issueId: i.id, trackingCode: i.trackingCode } });
  for (const a of st().accounts.values())
    for (const r of a.reports) if (r.issue.id === i.id) r.issue = { ...r.issue, status: i.status, reportCount: i.reportCount, resolvedAt: i.resolvedAt };
  return citizenReports;
}

function toFieldTask(i: IssueDetail): FieldTask {
  return {
    id: i.id,
    trackingCode: i.trackingCode,
    title: i.title,
    description: i.description,
    status: i.status,
    priority: i.priority,
    priorityScore: i.priorityScore,
    urgency: i.urgency,
    lifecycle: i.lifecycle,
    recurrenceIndex: i.recurrenceIndex,
    mobilityImpact: i.mobilityImpact,
    originChannel: i.originChannel,
    latitude: i.latitude,
    longitude: i.longitude,
    addressText: i.addressText,
    reportCount: i.reportCount,
    assignedAt: i.assignedAt,
    slaResolveDue: i.slaResolveDue,
    slaBreached: i.slaBreached,
    version: i.version,
    category: { code: i.category.code, nameTr: i.category.name, group: i.category.group, winterOps: i.category.winterOps },
    neighbourhood: i.neighbourhood ? { name: i.neighbourhood } : null,
    assignedTeam: i.assignedTeam,
    geo: i.geo,
    photoUrls: i.attachments.filter((a) => a.kind === "REPORT").map((a) => a.url),
  };
}

// ── Atık ──────────────────────────────────────────────────────────

function containerState(c: ContainerSummary): ContainerState {
  if (c.state === "OFFLINE") return "OFFLINE";
  return c.fillPercent >= c.fullThreshold ? "FULL" : c.fillPercent >= c.nearFullThreshold ? "NEAR_FULL" : "OK";
}

/** Sensör simülasyonu: doluluk dolum hızıyla artar; eşiği geçen konteyner için toplama görevi otomatik açılır */
function tickContainers(): void {
  const s = st();
  const hours = (Date.now() - s.loadedAt) / 3_600_000;
  for (const c of s.containers) {
    if (c.state === "OFFLINE") continue;
    // Demo hızlandırılmıştır: gerçek dolum hızının 20 katı
    c.fillPercent = Math.min(100, Math.round(c.baseFill + (c.fillRatePerHour ?? 0) * hours * 20));
    c.lastReadingAt = iso();
    c.state = containerState(c);
    if (c.activeIssue) {
      const i = s.issues.get(c.activeIssue.id);
      if (i) c.activeIssue = { id: i.id, trackingCode: i.trackingCode, status: i.status, assignedTeam: i.assignedTeam };
      if (i && !isOpen(i.status)) c.activeIssue = null;
    }
    if (c.state === "FULL" && !c.activeIssue) dispatchContainer(c, null);
  }
}

function dispatchContainer(c: ContainerSummary, actor: Account | null): StaffReportResult {
  const s = st();
  const category = s.categories.find((x) => x.code === "WASTE.CONTAINER_FULL") ?? s.categories.find((x) => x.group === "WASTE");
  if (!category) throw new ApiError(500, "NO_CATEGORY", "Atık kategorisi bulunamadı.");
  const { issue, outcome } = createOrMerge({
    category,
    latitude: c.latitude,
    longitude: c.longitude,
    description: `${c.code} · %${c.fillPercent} dolu (${actor ? "operatör talebi" : "sensör eşiği aşıldı"})`,
    channel: actor ? "STAFF_OBSERVATION" : "IOT_SENSOR",
    citizenUrgency: 2,
    mobility: null,
    photos: [],
    by: actor,
  });
  const best = rankTeams(issue.department.id, issue)[0];
  let assignment: WorkOrderResult | null = null;
  if (best && !issue.assignedTeam) assignment = assignTeam(issue, best.team.id, actor);
  c.activeIssue = { id: issue.id, trackingCode: issue.trackingCode, status: issue.status, assignedTeam: issue.assignedTeam };
  return {
    report: reportResult(issue, outcome, null, null, 0),
    assignment,
    assignmentSkipped: assignment ? null : issue.assignedTeam ? "Kayıt zaten bir ekipte." : "Uygun ekip bulunamadı.",
  };
}

function wasteOverview(): WasteOverview {
  const s = st();
  const cs = s.containers;
  const open = cs.filter((c) => c.activeIssue && isOpen(c.activeIssue.status)).length;
  const sorted = [...s.responseMinutes].sort((a, b) => a - b);
  return {
    generatedAt: iso(),
    kpis: {
      total: cs.length,
      full: cs.filter((c) => c.state === "FULL").length,
      nearFull: cs.filter((c) => c.state === "NEAR_FULL").length,
      offline: cs.filter((c) => c.state === "OFFLINE").length,
      lowBattery: cs.filter((c) => (c.batteryPercent ?? 100) < 20).length,
      fillingSoon: cs.filter((c) => c.state === "OK" && c.predictedFullAt && Date.parse(c.predictedFullAt) - Date.now() < 6 * 3_600_000).length,
      openTasks: open,
      emptiedLast24h: s.emptiedAt.filter((t) => Date.now() - t < 86_400_000).length,
      medianResponseMinutes: sorted.length ? (sorted[Math.floor(sorted.length / 2)] ?? null) : null,
      litterReports60d: s.litter.reports60d,
      openLitterReports: s.litter.open,
    },
    hotspots: s.hotspots,
  };
}

// ── Yanıt üreticileri ─────────────────────────────────────────────

function reportResult(i: IssueDetail, outcome: "CREATED" | "MERGED", mergeDistance: number | null, recurrence: CreateReportResult["recurrence"], photoCount: number): CreateReportResult {
  const nearby =
    outcome === "CREATED"
      ? st().teams.filter((t) => t.department.id === i.department.id && inField(t) && t.location && haversineM(t.location, i) <= NEARBY_RADIUS_KM * 1000).reduce((n, t) => n + t.memberCount, 0)
      : 0;
  return {
    outcome,
    replayed: false,
    reportId: i.reports[0]?.id ?? null,
    issue: { id: i.id, trackingCode: i.trackingCode, status: i.status, priority: i.priority, reportCount: i.reportCount, category: { name: i.category.name }, neighbourhood: i.neighbourhood },
    merge: mergeDistance !== null ? { distanceM: round1(mergeDistance) } : null,
    recurrence,
    photoCount,
    nearbyFieldStaffNotified: nearby,
  };
}

function fieldStatus(a: Account): FieldStatus {
  const t = st().teams.find((x) => x.id === a.teamId);
  return {
    teams: t ? [{ id: t.id, name: t.name, department: t.department.name, dutyStatus: t.dutyStatus, lastLocationAt: t.location?.updatedAt ?? null, isInField: inField(t) }] : [],
  };
}

function issueOr404(id: string): IssueDetail {
  const i = st().issues.get(id);
  if (!i) throw new ApiError(404, "NOT_FOUND", "Kayıt bulunamadı.");
  return refreshSla(i);
}

function checkVersion(i: IssueDetail, expected: unknown): void {
  if (expected !== undefined && expected !== null && Number(expected) !== i.version)
    throw new ApiError(409, "VERSION_CONFLICT", "Kayıt bu arada başka biri tarafından güncellendi. Sayfayı yenileyip tekrar deneyin.");
}

function track(input: string): TrackResult {
  const code = input.trim().toUpperCase();
  const i = [...st().issues.values()].find((x) => x.trackingCode === code);
  if (!i) throw new ApiError(404, "NOT_FOUND", "Bu takip koduyla bir kayıt bulunamadı.");
  return {
    trackingCode: i.trackingCode,
    status: i.status,
    statusLabel: i.statusLabel,
    lifecycle: i.lifecycle,
    category: { name: i.category.name, group: i.category.group },
    neighbourhood: i.neighbourhood,
    responsibleUnit: i.department.name,
    approximateLocation: { latitude: Math.round(i.latitude * 1000) / 1000, longitude: Math.round(i.longitude * 1000) / 1000 },
    reportCount: i.reportCount,
    firstReportedAt: i.firstReportedAt,
    resolvedAt: i.resolvedAt,
    hasResolutionPhoto: i.attachments.some((a) => a.kind === "AFTER"),
    timeline: i.history.map((h) => ({ status: h.to, label: h.label, at: h.at })),
  };
}

// ── İstek yönlendirici ────────────────────────────────────────────

export interface DemoRequest {
  method: "GET" | "POST";
  path: string;
  body: Record<string, unknown>;
  user: SessionUser | null;
}

const num = (v: unknown) => (v === undefined || v === null || v === "" ? NaN : Number(v));
const str = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));
const photoList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export function handle(req: DemoRequest): unknown {
  const s = st();
  const [pathname = "", search = ""] = req.path.split("?");
  const q = new URLSearchParams(search);
  const seg = pathname.split("/").filter(Boolean);
  const route = `${req.method} /${seg.map((x, k) => (k > 0 && /^(d-|[0-9a-f]{8}-)/.test(x) ? ":id" : x)).join("/")}`;
  const id = seg.find((x, k) => k > 0 && /^(d-|[0-9a-f]{8}-)/.test(x)) ?? "";
  const b = req.body;

  if (req.method === "GET" && seg[0] === "public" && seg[1] === "track") return track(decodeURIComponent(seg[2] ?? ""));

  switch (route) {
    // ── Herkese açık ──
    case "GET /public/categories":
      return { items: s.categories };

  }

  const me = account(req.user);

  switch (route) {
    // ── Vatandaş ──
    case "GET /reports/mine":
      return { items: me.reports };

    case "POST /triage/analyze": {
      const category = s.categories.find((x) => x.id === str(b.categoryId));
      if (!category) throw new ApiError(422, "VALIDATION", "Kategori seçin.");
      const text = str(b.text);
      const tri = triage(text, { code: category.code, baseWeight: s.fx.baseWeights[category.code] ?? 5, winterOps: category.winterOps });
      const suggested = tri.suggested ? s.categories.find((x) => x.code === tri.suggested?.code) : null;
      const lat = num(b.latitude);
      const lng = num(b.longitude);
      const duplicates: TriageAnalysis["duplicates"] = [];
      if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
        const mine = stems(text);
        for (const i of s.issues.values()) {
          if (!isOpen(i.status) || i.category.group !== category.group) continue;
          const d = haversineM(i, { latitude: lat, longitude: lng });
          if (d > 250) continue;
          const sim = jaccard(mine, stems(`${i.title} ${i.description ?? ""}`));
          const same = i.category.code === category.code;
          const score = round1((1 - d / 250) * 0.6 + sim * 0.25 + (same ? 0.15 : 0));
          duplicates.push({
            issueId: i.id, trackingCode: i.trackingCode, title: i.title, status: i.status, categoryCode: i.category.code,
            distanceM: Math.round(d), textSimilarity: round1(sim), score, likely: score >= 0.5,
            reasons: [`${Math.round(d)} m uzaklıkta`, same ? "Aynı kategori" : "Aynı kategori grubu"],
          });
        }
        duplicates.sort((x, y) => y.score - x.score);
      }
      return {
        urgency: { score: tri.score, level: levelOf(tri.score), base: tri.base, signals: tri.signals },
        suggestedCategory: suggested && tri.suggested ? { id: suggested.id, code: suggested.code, nameTr: suggested.nameTr, confidence: tri.suggested.confidence, terms: tri.suggested.terms } : null,
        detectedMobilityImpact: tri.detectedMobility,
        duplicates: duplicates.slice(0, 5),
      } satisfies TriageAnalysis;
    }

    case "POST /reports": {
      const category = s.categories.find((x) => x.id === str(b.categoryId));
      if (!category) throw new ApiError(422, "VALIDATION", "Kategori seçin.");
      const latitude = num(b.latitude);
      const longitude = num(b.longitude);
      if (Number.isNaN(latitude) || Number.isNaN(longitude)) throw new ApiError(422, "VALIDATION", "Konum seçin.");
      const photos = photoList(b.photos);
      const res = createOrMerge({
        category, latitude, longitude,
        description: str(b.description) || null,
        channel: (str(b.channel) || "PWA") as ReportChannel,
        citizenUrgency: Number(b.citizenUrgency ?? 2),
        mobility: (str(b.mobilityImpact) || null) as MobilityImpact | null,
        photos, by: me,
      });
      const i = res.issue;
      me.reports.unshift({
        id: i.reports[0]?.id ?? uid(),
        createdAt: iso(),
        wasMerged: res.outcome === "MERGED",
        issue: { id: i.id, trackingCode: i.trackingCode, title: i.title, status: i.status, priority: i.priority, reportCount: i.reportCount, resolvedAt: i.resolvedAt, category: { code: i.category.code, nameTr: i.category.name } },
      });
      if (res.outcome === "CREATED")
        notify((a) => DISPATCH.includes(a.user.role), { type: "NEW_ISSUE", title: i.urgency === "CRITICAL" ? "Kritik yeni bildirim" : "Yeni bildirim", body: `${i.trackingCode} · ${i.title}`, payload: { issueId: i.id } });
      return reportResult(i, res.outcome, res.mergeDistance, res.recurrence, photos.length);
    }

    // ── Saha ──
    case "GET /work-orders/mine":
      return {
        items: [...s.issues.values()]
          .filter((i) => i.assignedTeam?.id === me.teamId && ["ASSIGNED", "IN_PROGRESS", "ON_HOLD"].includes(i.status))
          .map(refreshSla)
          .sort((x, y) => y.priorityScore - x.priorityScore)
          .map(toFieldTask),
      };

    case "GET /field/me":
      return fieldStatus(me);

    case "POST /field/duty": {
      const t = s.teams.find((x) => x.id === me.teamId);
      if (!t) throw new ApiError(403, "NO_TEAM", "Bir ekibe bağlı değilsiniz.");
      t.dutyStatus = str(b.dutyStatus) as TeamDutyStatus;
      if (t.dutyStatus !== "OFF_DUTY") t.location = { latitude: t.location?.latitude ?? t.base?.latitude ?? 39.9055, longitude: t.location?.longitude ?? t.base?.longitude ?? 41.2715, updatedAt: iso() };
      return fieldStatus(me);
    }

    case "POST /field/location": {
      const t = s.teams.find((x) => x.id === me.teamId);
      if (!t) throw new ApiError(403, "NO_TEAM", "Bir ekibe bağlı değilsiniz.");
      // Demo: telefon Erzurum dışındaysa ekip konumu kent içinde tutulur (sıralama anlamlı kalsın)
      const lat = num(b.latitude);
      const lng = num(b.longitude);
      const inCity = Math.abs(lat - 39.9) < 0.3 && Math.abs(lng - 41.25) < 0.3;
      t.location = inCity ? { latitude: lat, longitude: lng, updatedAt: iso() } : { latitude: t.location?.latitude ?? 39.9055, longitude: t.location?.longitude ?? 41.2715, updatedAt: iso() };
      return fieldStatus(me);
    }

    case "POST /work-orders/:id/start": {
      const i = issueOr404(id);
      if (i.assignedTeam?.id !== me.teamId) throw new ApiError(403, "FORBIDDEN", "Bu iş ekibinize atanmamış.");
      checkVersion(i, b.expectedVersion);
      i.startedAt = iso();
      history(i, "IN_PROGRESS", me.user.role, "Ekip çalışmaya başladı");
      const t = s.teams.find((x) => x.id === me.teamId);
      if (t) t.dutyStatus = "ON_TASK";
      const citizens = notifyReporters(i, "ISSUE_IN_PROGRESS", "Ekip çalışmaya başladı", `${i.trackingCode} numaralı bildiriminiz için ekip sahada.`);
      return { action: "START", issue: { id: i.id, trackingCode: i.trackingCode, status: i.status, version: i.version, assignedTeam: i.assignedTeam }, notifiedCitizenCount: citizens, notifiedStaffCount: 0 } satisfies WorkOrderResult;
    }

    case "POST /work-orders/:id/resolve": {
      const i = issueOr404(id);
      if (i.assignedTeam?.id !== me.teamId) throw new ApiError(403, "FORBIDDEN", "Bu iş ekibinize atanmamış.");
      checkVersion(i, b.expectedVersion);
      const note = str(b.resolutionNote).trim();
      if (note.length < 10) throw new ApiError(422, "VALIDATION", "Çözüm notu en az 10 karakter olmalı.");
      const after = photoList(b.afterPhotos);
      if (!after.length) throw new ApiError(422, "AFTER_PHOTO_REQUIRED", "Onarım sonrası fotoğraf zorunludur.");
      const actions = str(b.actions).split(",").filter(Boolean) as ResolutionAction[];
      if (i.category.winterOps && !actions.length) throw new ApiError(422, "ACTIONS_REQUIRED", "Kış işlerinde yapılan müdahaleyi seçin.");
      const before = photoList(b.beforePhotos);
      i.attachments.push(
        ...before.map((url) => ({ id: uid(), kind: "BEFORE" as const, source: null, url, createdAt: iso() })),
        ...after.map((url) => ({ id: uid(), kind: "AFTER" as const, source: null, url, createdAt: iso() })),
      );
      i.resolutionNote = note;
      i.resolutionActions = actions;
      i.resolvedAt = iso();
      i.urgency = "RESOLVED";
      i.lifecycle = "RESOLVED";
      history(i, "RESOLVED", me.user.role, note);
      refreshSla(i);
      const c = s.containers.find((x) => x.activeIssue?.id === i.id);
      if (c) {
        c.baseFill = 3 - ((c.fillRatePerHour ?? 0) * (Date.now() - s.loadedAt) * 20) / 3_600_000;
        c.fillPercent = 3;
        c.state = "OK";
        c.lastEmptiedAt = iso();
        c.activeIssue = null;
        s.emptiedAt.push(Date.now());
        if (i.assignedAt) s.responseMinutes.push(Math.round((Date.now() - Date.parse(i.assignedAt)) / 60_000));
      }
      const t = s.teams.find((x) => x.id === me.teamId);
      if (t && t.dutyStatus === "ON_TASK" && ![...s.issues.values()].some((x) => x.assignedTeam?.id === t.id && x.status === "IN_PROGRESS")) t.dutyStatus = "AVAILABLE";
      const citizens = notifyReporters(i, "ISSUE_RESOLVED", "Bildirdiğiniz sorun çözüldü", `${i.trackingCode} numaralı bildiriminiz çözüldü.`);
      notify((a) => DISPATCH.includes(a.user.role), { type: "ISSUE_RESOLVED", title: "İş kapatıldı", body: `${i.trackingCode} · ${i.assignedTeam?.name ?? ""}`, payload: { issueId: i.id } });
      return { action: "RESOLVE", issue: { id: i.id, trackingCode: i.trackingCode, status: i.status, version: i.version, assignedTeam: i.assignedTeam }, notifiedCitizenCount: citizens, notifiedStaffCount: 0 } satisfies WorkOrderResult;
    }

    // ── Merkez ──
    case "GET /issues": {
      requireRole(me, STAFF);
      const items: IssueListItem[] = [...s.issues.values()].map(refreshSla).filter(listed);
      const byUrgency: Record<string, number> = {};
      const byLifecycle: Record<string, number> = {};
      for (const i of items) {
        byUrgency[i.urgency] = (byUrgency[i.urgency] ?? 0) + 1;
        byLifecycle[i.lifecycle] = (byLifecycle[i.lifecycle] ?? 0) + 1;
      }
      return { items, summary: { total: items.length, byUrgency, byLifecycle, slaBreached: items.filter((i) => i.slaBreached).length }, generatedAt: iso() };
    }

    case "GET /issues/:id":
      requireRole(me, [...STAFF, "FIELD_AGENT"]);
      return issueOr404(id);

    case "GET /work-orders/:id/team-suggestions": {
      requireRole(me, DISPATCH);
      const i = issueOr404(id);
      return {
        issue: { id: i.id, trackingCode: i.trackingCode, latitude: i.latitude, longitude: i.longitude, departmentId: i.department.id },
        suggestions: rankTeams(i.department.id, i),
        assumptions: { roadFactor: ROAD_FACTOR, avgSpeedKmh: AVG_SPEED_KMH, locationTtlMinutes: LOCATION_TTL_MIN },
      };
    }

    case "POST /work-orders/:id/assign": {
      requireRole(me, DISPATCH);
      const i = issueOr404(id);
      if (!isOpen(i.status)) throw new ApiError(409, "ISSUE_CLOSED", "Kapalı bir kayda ekip atanamaz.");
      checkVersion(i, b.expectedVersion);
      return assignTeam(i, str(b.teamId), me);
    }

    case "GET /dispatch/rank": {
      requireRole(me, STAFF);
      const category = s.categories.find((x) => x.id === q.get("categoryId"));
      if (!category) throw new ApiError(422, "VALIDATION", "Kategori bulunamadı.");
      return { suggestions: rankTeams(category.defaultDepartmentId, { latitude: Number(q.get("latitude")), longitude: Number(q.get("longitude")) }) };
    }

    case "GET /teams":
      requireRole(me, STAFF);
      return { items: s.teams.map(liveTeam) };

    case "GET /waste/overview":
      requireRole(me, STAFF);
      tickContainers();
      return wasteOverview();

    case "GET /waste/containers":
      requireRole(me, STAFF);
      tickContainers();
      return { items: s.containers.map(({ baseFill: _b, ...c }) => c) };

    case "GET /waste/containers/:id": {
      requireRole(me, STAFF);
      const c = s.containers.find((x) => x.id === id);
      if (!c) throw new ApiError(404, "NOT_FOUND", "Konteyner bulunamadı.");
      const { baseFill: _b, ...rest } = c;
      return { ...rest, readings: [], nearbyLittering: [] };
    }

    case "POST /waste/containers/:id/dispatch": {
      requireRole(me, DISPATCH);
      const c = s.containers.find((x) => x.id === id);
      if (!c) throw new ApiError(404, "NOT_FOUND", "Konteyner bulunamadı.");
      if (c.activeIssue) throw new ApiError(409, "ALREADY_DISPATCHED", "Bu konteyner için zaten açık bir görev var.");
      return dispatchContainer(c, me);
    }

    case "GET /drones": {
      requireRole(me, STAFF);
      const minutes = (Date.now() - s.loadedAt) / 60_000;
      return {
        items: s.drones.map((d) => ({
          ...d,
          batteryPercent: d.status === "IN_FLIGHT" && d.batteryPercent !== null ? Math.max(15, Math.round(d.batteryPercent - minutes * 0.5)) : d.batteryPercent,
          lastTelemetryAt: d.status === "IN_FLIGHT" ? iso() : d.lastTelemetryAt,
          pendingDetections: s.detections.filter((x) => x.status === "PENDING_REVIEW" && x.drone.code === d.code).length,
        })),
      };
    }

    case "GET /drones/detections": {
      requireRole(me, STAFF);
      const status = q.get("status") ?? "PENDING_REVIEW";
      return { items: s.detections.filter((d) => d.status === status).sort((x, y) => Date.parse(y.detectedAt) - Date.parse(x.detectedAt)) };
    }

    case "POST /drones/detections/:id/confirm": {
      requireRole(me, DISPATCH);
      const d = s.detections.find((x) => x.id === id);
      if (!d) throw new ApiError(404, "NOT_FOUND", "Tespit bulunamadı.");
      if (d.status !== "PENDING_REVIEW") throw new ApiError(409, "ALREADY_REVIEWED", "Bu tespit zaten incelendi.");
      const category = s.categories.find((x) => x.code === d.categoryCode);
      if (!category) throw new ApiError(422, "VALIDATION", "Tespitin kategorisi bulunamadı.");
      const { issue } = createOrMerge({
        category, latitude: d.latitude, longitude: d.longitude,
        description: `Drone tespiti (${d.drone.code} · güven %${Math.round(d.confidence * 100)}): ${d.typeLabel}`,
        channel: "DRONE", citizenUrgency: 2, mobility: null, photos: [], by: me,
      });
      const teamId = str(b.assignTeamId);
      if (teamId && !issue.assignedTeam && isOpen(issue.status)) assignTeam(issue, teamId, me);
      d.status = "CONFIRMED";
      d.reviewedBy = me.user.fullName;
      d.issue = { id: issue.id, trackingCode: issue.trackingCode, status: issue.status, assignedTeam: issue.assignedTeam ? { name: issue.assignedTeam.name } : null };
      return d;
    }

    case "POST /drones/detections/:id/dismiss": {
      requireRole(me, DISPATCH);
      const d = s.detections.find((x) => x.id === id);
      if (!d) throw new ApiError(404, "NOT_FOUND", "Tespit bulunamadı.");
      d.status = "DISMISSED";
      d.reviewedBy = me.user.fullName;
      return d;
    }

    // ── Ortak ──
    case "GET /notifications": {
      const limit = Number(q.get("limit") ?? 30);
      return { items: me.notifications.slice(0, limit), unreadCount: me.notifications.filter((n) => !n.readAt).length };
    }

    case "POST /notifications/read-all":
      for (const n of me.notifications) n.readAt ??= iso();
      return { ok: true };
  }

  throw new ApiError(404, "NOT_FOUND", `Demo modunda desteklenmeyen istek: ${req.method} ${pathname}`);
}
