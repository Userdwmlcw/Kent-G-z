/** Backend yanıt tipleri — backend/src altındaki servislerle birebir eşleşir */

export type UserRole = "CITIZEN" | "OPERATOR" | "FIELD_AGENT" | "DEPT_MANAGER" | "ANALYST" | "ADMIN";
export type IssueStatus =
  | "NEW"
  | "VERIFIED"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "ON_HOLD"
  | "RESOLVED"
  | "CLOSED"
  | "REJECTED"
  | "DUPLICATE"
  | "REOPENED";
export type Priority = "P1" | "P2" | "P3" | "P4";
export type CategoryGroup = "INFRASTRUCTURE" | "WASTE" | "ROAD" | "LIGHTING" | "PARKS" | "WEATHER" | "OTHER";
export type IssueLifecycle = "FIRST_TIME" | "RECURRING" | "RESOLVED";
export type IssueUrgency = "CRITICAL" | "HIGH" | "NORMAL" | "RESOLVED";
export type TeamDutyStatus = "OFF_DUTY" | "AVAILABLE" | "ON_TASK";
export type MobilityImpact = "SLOWED" | "PEDESTRIAN_DIFFICULT" | "VEHICLE_DIFFICULT" | "BLOCKED";
export type ReportChannel = "WEB" | "PWA" | "OPERATOR_PHONE" | "CAMERA" | "STAFF_OBSERVATION" | "IOT_SENSOR" | "DRONE";
export type ResolutionAction =
  | "SNOW_PLOWING"
  | "SALTING"
  | "GRITTING"
  | "SNOW_HAULING"
  | "ICICLE_REMOVAL"
  | "ROOF_SNOW_REMOVAL"
  | "SAFETY_CORDON"
  | "DRAIN_CLEARING";
export type CameraCondition = "CLEAR" | "SNOW_LIGHT" | "SNOW_HEAVY" | "ICE" | "ROOF_ICE" | "FLOOD" | "TRAFFIC_JAM" | "ACCIDENT" | "OTHER";
export type CameraStreamType = "HLS" | "MJPEG" | "SNAPSHOT" | "SIMULATED";

export interface SessionUser {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  department: { id: string; name: string } | null;
}

export interface AuthResult {
  accessToken: string;
  tokenType: "Bearer";
  user: SessionUser;
}

export interface Category {
  id: string;
  code: string;
  group: CategoryGroup;
  nameTr: string;
  icon: string | null;
  color: string | null;
  mergeEnabled: boolean;
  dedupRadiusM: number;
  winterOps: boolean;
  defaultDepartmentId: string;
}

export interface GeoReference {
  latitude: number;
  longitude: number;
  decimal: string;
  dms: string;
  googleMapsUrl: string;
  directionsUrl: string;
}

export interface IssueListItem {
  id: string;
  trackingCode: string;
  title: string;
  status: IssueStatus;
  statusLabel: string;
  priority: Priority;
  priorityScore: number;
  urgency: IssueUrgency;
  lifecycle: IssueLifecycle;
  recurrenceIndex: number;
  mobilityImpact: MobilityImpact | null;
  originChannel: ReportChannel;
  /** Akıllı sınıflandırma aciliyeti (1–10) */
  urgencyScore: number | null;
  latitude: number;
  longitude: number;
  category: { code: string; name: string; group: CategoryGroup; color: string | null; icon: string | null; winterOps: boolean };
  neighbourhood: string | null;
  reportCount: number;
  supportCount: number;
  firstReportedAt: string;
  lastReportedAt: string;
  resolvedAt: string | null;
  slaResolveDue: string | null;
  slaBreached: boolean;
  nearCriticalFacility: boolean;
  assignedTeam: { id: string; name: string } | null;
  version: number;
  updatedAt: string;
}

export interface IssueListResponse {
  items: IssueListItem[];
  summary: {
    total: number;
    byUrgency: Partial<Record<IssueUrgency, number>>;
    byLifecycle: Partial<Record<IssueLifecycle, number>>;
    slaBreached: number;
  };
  generatedAt: string;
}

export interface IssueDetail extends IssueListItem {
  description: string | null;
  addressText: string | null;
  resolutionNote: string | null;
  resolutionActions: ResolutionAction[];
  assignedAt: string | null;
  startedAt: string | null;
  department: { id: string; name: string };
  weatherAlert: { title: string; severity: string } | null;
  geo: GeoReference;
  reports: Array<{
    id: string;
    createdAt: string;
    description: string | null;
    citizenUrgency: number;
    channel: string;
    wasMerged: boolean;
    mergeDistanceM: number | null;
    camera: { id: string; code: string; name: string } | null;
    aiUrgency: number | null;
    aiSignals: Array<{ label: string; kind: string; points: number }> | null;
  }>;
  attachments: Array<{
    id: string;
    kind: "REPORT" | "BEFORE" | "AFTER" | "INTERNAL";
    source: ReportChannel | null;
    url: string;
    createdAt: string;
  }>;
  history: Array<{ from: IssueStatus | null; to: IssueStatus; label: string; note: string | null; at: string; actorRole: UserRole | null }>;
  recurrenceChain: Array<{ id: string; trackingCode: string; firstReportedAt: string; resolvedAt: string | null }>;
}

export interface TeamSuggestion {
  team: { id: string; name: string; department: { id: string; name: string }; vehicleCode: string | null };
  dutyStatus: TeamDutyStatus;
  isInField: boolean;
  source: "FIELD" | "BASE" | "UNKNOWN";
  location: { latitude: number; longitude: number; updatedAt: string | null; ageMinutes: number | null } | null;
  distanceKm: number | null;
  etaMinutes: number | null;
  openTaskCount: number;
  score: number;
  recommended: boolean;
  reasons: string[];
}

export interface TeamSuggestionResult {
  issue: { id: string; trackingCode: string; latitude: number; longitude: number; departmentId: string };
  suggestions: TeamSuggestion[];
  assumptions: { roadFactor: number; avgSpeedKmh: number; locationTtlMinutes: number };
}

export interface TeamItem {
  id: string;
  name: string;
  department: { id: string; name: string; code: string };
  vehicleCode: string | null;
  dutyStatus: TeamDutyStatus;
  isInField: boolean;
  location: { latitude: number; longitude: number; updatedAt: string | null } | null;
  base: { latitude: number; longitude: number } | null;
  openTaskCount: number;
  memberCount: number;
}

export type BlindSpotLevel = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";

export interface BlindSpotReport {
  window: { from: string; to: string; days: number };
  resolution: number;
  generatedAt: string;
  summary: {
    totalIssues: number;
    cellsAnalyzed: number;
    blindSpotCount: number;
    byLevel: Record<BlindSpotLevel, number>;
    maxDensityScore: number;
    /** Getis-Ord Gi* ile istatistiksel olarak anlamlı (≥%90 güven) sıcak nokta sayısı */
    significantHotspots: number;
  };
  heatmap: { points: Array<[number, number, number]>; maxIntensity: 1 };
  hexagons: {
    type: "FeatureCollection";
    features: Array<{
      type: "Feature";
      id: string;
      geometry: { type: "Polygon"; coordinates: number[][][] };
      properties: {
        cell: string;
        densityScore: number;
        level: BlindSpotLevel;
        issueCount: number;
        overdueCount: number;
        recurrenceCount: number;
        avgDelayHours: number;
        isBlindSpot: boolean;
        /** Getis-Ord Gi* z-skoru */
        giStar: number;
      };
    }>;
  };
  blindSpots: Array<{
    cell: string;
    center: { latitude: number; longitude: number };
    level: BlindSpotLevel;
    reasons: string[];
    scores: { densityScore: number; giStar: number; giConfidence: 90 | 95 | 99 | null };
    metrics: { issueCount: number; overdueCount: number; recurrenceCount: number; avgDelayHours: number };
    neighbourhood: string | null;
    dominantCategory: { code: string; name: string };
  }>;
}

export interface CreateReportResult {
  outcome: "CREATED" | "MERGED" | "ALREADY_REPORTED";
  replayed: boolean;
  reportId: string | null;
  issue: {
    id: string;
    trackingCode: string;
    status: IssueStatus;
    priority: Priority;
    reportCount: number;
    category: { name: string };
    neighbourhood: string | null;
  };
  merge: { distanceM: number } | null;
  recurrence: { previousTrackingCode: string; recurrenceIndex: number } | null;
  photoCount: number;
  nearbyFieldStaffNotified: number;
}

export interface DuplicateCandidate {
  issueId: string;
  trackingCode: string;
  title: string;
  status: IssueStatus;
  distanceM: number;
  reportCount: number;
}

export interface TrackResult {
  trackingCode: string;
  status: IssueStatus;
  statusLabel: string;
  lifecycle: IssueLifecycle;
  category: { name: string; group: CategoryGroup };
  neighbourhood: string | null;
  responsibleUnit: string | null;
  approximateLocation: { latitude: number; longitude: number };
  reportCount: number;
  firstReportedAt: string;
  resolvedAt: string | null;
  hasResolutionPhoto: boolean;
  timeline: Array<{ status: IssueStatus; label: string; at: string }>;
}

export interface MyReport {
  id: string;
  createdAt: string;
  wasMerged: boolean;
  issue: {
    id: string;
    trackingCode: string;
    title: string;
    status: IssueStatus;
    priority: Priority;
    reportCount: number;
    resolvedAt: string | null;
    category: { code: string; nameTr: string };
  };
}

export interface FieldTask {
  id: string;
  trackingCode: string;
  title: string;
  description: string | null;
  status: IssueStatus;
  priority: Priority;
  priorityScore: number;
  urgency: IssueUrgency;
  lifecycle: IssueLifecycle;
  recurrenceIndex: number;
  mobilityImpact: MobilityImpact | null;
  originChannel: ReportChannel;
  latitude: number;
  longitude: number;
  addressText: string | null;
  reportCount: number;
  assignedAt: string | null;
  slaResolveDue: string | null;
  slaBreached: boolean;
  version: number;
  category: { code: string; nameTr: string; group: CategoryGroup; winterOps: boolean };
  neighbourhood: { name: string } | null;
  assignedTeam: { id: string; name: string } | null;
  geo: GeoReference;
  photoUrls: string[];
}

export interface FieldStatus {
  teams: Array<{
    id: string;
    name: string;
    department: string;
    dutyStatus: TeamDutyStatus;
    lastLocationAt: string | null;
    isInField: boolean;
  }>;
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  payload: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
}

export interface WorkOrderResult {
  action: "ASSIGN" | "START" | "RESOLVE";
  issue: { id: string; trackingCode: string; status: IssueStatus; version: number; assignedTeam: { name: string } | null };
  notifiedCitizenCount: number;
  notifiedStaffCount: number;
}

export interface CameraSummary {
  id: string;
  code: string;
  name: string;
  latitude: number;
  longitude: number;
  headingDeg: number | null;
  streamType: CameraStreamType;
  streamUrl: string | null;
  simulationProfile: string | null;
  status: "ONLINE" | "OFFLINE" | "MAINTENANCE";
  neighbourhood: string | null;
  department: { id: string; name: string } | null;
  lastCondition: CameraCondition;
  lastConditionAt: string | null;
  lastObservation: { at: string; condition: CameraCondition; note: string | null; observer: string } | null;
  nearbyOpenIssues: number;
  geo: GeoReference;
}

export interface CameraDetail extends CameraSummary {
  observations: Array<{ id: string; condition: CameraCondition; note: string | null; issueId: string | null; at: string; observer: string }>;
  nearbyIssues: Array<{
    id: string;
    trackingCode: string;
    title: string;
    status: IssueStatus;
    urgency: IssueUrgency;
    lifecycle: IssueLifecycle;
    distanceM: number;
  }>;
}

export interface StaffReportResult {
  report: CreateReportResult;
  assignment: WorkOrderResult | null;
  assignmentSkipped: string | null;
}

// ── Akıllı sınıflandırma ──────────────────────────────────────────

export type UrgencyLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface DuplicateSuspect {
  issueId: string;
  trackingCode: string;
  title: string;
  status: IssueStatus;
  categoryCode: string;
  distanceM: number;
  textSimilarity: number;
  score: number;
  likely: boolean;
  reasons: string[];
}

export interface TriageAnalysis {
  urgency: {
    score: number;
    level: UrgencyLevel;
    base: number;
    signals: Array<{ label: string; kind: string; points: number; term: string }>;
  };
  suggestedCategory: { id: string; code: string; nameTr: string; confidence: number; terms: string[] } | null;
  detectedMobilityImpact: MobilityImpact | null;
  duplicates: DuplicateSuspect[];
}

export interface MergeResult {
  target: { id: string; trackingCode: string; reportCount: number };
  source: { id: string; trackingCode: string };
  movedReports: number;
  notifiedCitizenCount: number;
}

// ── Kent Sağlığı Raporu ───────────────────────────────────────────

export type HealthLevel = "GOOD" | "FAIR" | "POOR" | "CRITICAL";

export interface SetMetrics {
  total: number;
  open: number;
  resolved: number;
  openOverdue: number;
  slaCompliance: number | null;
  medianResolutionHours: number | null;
  recurrenceRate: number;
  recurringCount: number;
  avgUrgency: number | null;
  healthScore: number;
}

export interface CityHealthReport {
  window: { from: string; to: string; days: number };
  generatedAt: string;
  kpis: SetMetrics & {
    level: HealthLevel;
    previous: { total: number; slaCompliance: number | null; medianResolutionHours: number | null; healthScore: number | null };
  };
  weeklyTrend: Array<{ week: string; opened: number; resolved: number; resolvedLate: number }>;
  categoryGroups: Array<SetMetrics & { group: CategoryGroup }>;
  neighbourhoods: Array<
    SetMetrics & {
      id: string;
      name: string;
      district: string;
      population: number | null;
      per10k: number | null;
      topCategory: { name: string; count: number } | null;
      level: HealthLevel;
    }
  >;
  teams: Array<{
    id: string;
    name: string;
    department: string;
    assigned: number;
    resolved: number;
    openBacklog: number;
    avgWaitHours: number | null;
    avgFieldHours: number | null;
    medianResolutionHours: number | null;
    slaCompliance: number | null;
  }>;
  departments: Array<SetMetrics & { id: string; name: string }>;
  weather: {
    series: Array<{ date: string; precipitationMm: number; snowfallCm: number; waterIssues: number; winterIssues: number }>;
    correlation: { sameDay: number | null; nextDay: number | null; days: number };
  };
  maintenance: Array<{
    key: string;
    category: { code: string; name: string; group: CategoryGroup };
    neighbourhood: string | null;
    latitude: number;
    longitude: number;
    occurrences: number;
    firstAt: string;
    lastAt: string;
    medianIntervalDays: number | null;
    predictedNextAt: string | null;
    daysUntilNext: number | null;
    isOpenNow: boolean;
    weatherLinkedShare: number;
    riskScore: number;
    riskLevel: "HIGH" | "MEDIUM" | "LOW";
    recommendation: string;
    trigger: string | null;
    trackingCodes: string[];
  }>;
}

// ── Akıllı atık yönetimi ──────────────────────────────────────────

export type ContainerState = "OK" | "NEAR_FULL" | "FULL" | "OFFLINE";

export interface ContainerSummary {
  id: string;
  code: string;
  sensorId: string | null;
  address: string | null;
  latitude: number;
  longitude: number;
  type: "DOMESTIC" | "RECYCLING" | "GLASS" | "UNDERGROUND";
  capacityLiters: number;
  fullThreshold: number;
  nearFullThreshold: number;
  fillPercent: number;
  temperatureC: number | null;
  batteryPercent: number | null;
  fillRatePerHour: number | null;
  predictedFullAt: string | null;
  lastReadingAt: string | null;
  lastEmptiedAt: string | null;
  neighbourhood: string | null;
  state: ContainerState;
  activeIssue: { id: string; trackingCode: string; status: IssueStatus; assignedTeam: { id: string; name: string } | null } | null;
}

export interface ContainerDetail extends ContainerSummary {
  readings: Array<{ fillPercent: number; at: string; source: "SENSOR" | "MANUAL" | "DRONE" }>;
  nearbyLittering: Array<{ id: string; trackingCode: string; title: string; status: IssueStatus; firstReportedAt: string; distanceM: number }>;
}

export interface WasteOverview {
  generatedAt: string;
  kpis: {
    total: number;
    full: number;
    nearFull: number;
    offline: number;
    lowBattery: number;
    fillingSoon: number;
    openTasks: number;
    emptiedLast24h: number;
    medianResponseMinutes: number | null;
    litterReports60d: number;
    openLitterReports: number;
  };
  hotspots: Array<{
    kind: "CONTAINER" | "NO_CONTAINER";
    label: string;
    latitude: number;
    longitude: number;
    neighbourhood: string | null;
    litterReports: number;
    fullEvents: number;
    containerCode: string | null;
    recommendation: string;
  }>;
}

// ── Drone gözetimi ────────────────────────────────────────────────

export type DroneStatus = "IDLE" | "IN_FLIGHT" | "CHARGING" | "MAINTENANCE" | "OFFLINE";
export type DetectionType =
  | "SNOW_ACCUMULATION"
  | "ROAD_BLOCKED_SNOW"
  | "ICE"
  | "ROOF_ICE"
  | "LITTERING"
  | "ILLEGAL_DUMPING"
  | "CONTAINER_OVERFLOW"
  | "FLOOD"
  | "ROAD_DAMAGE"
  | "FALLEN_TREE"
  | "TRAFFIC_CONGESTION";
export type DetectionStatus = "PENDING_REVIEW" | "CONFIRMED" | "DISMISSED";
export type MissionPurpose = "WINTER_SURVEY" | "WASTE_SURVEY" | "TRAFFIC" | "FLOOD" | "GENERAL";

export interface DroneMissionItem {
  id: string;
  droneId: string;
  name: string;
  purpose: MissionPurpose;
  waypoints: Array<{ latitude: number; longitude: number; altitudeM?: number }>;
  status: "PLANNED" | "IN_PROGRESS" | "COMPLETED" | "ABORTED";
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  drone?: { code: string; name: string };
  _count?: { detections: number };
}

export interface DroneItem {
  id: string;
  code: string;
  name: string;
  model: string | null;
  department: string | null;
  status: DroneStatus;
  batteryPercent: number | null;
  position: { latitude: number; longitude: number; altitudeM: number | null } | null;
  headingDeg: number | null;
  base: { latitude: number; longitude: number };
  lastTelemetryAt: string | null;
  activeMission: DroneMissionItem | null;
  plannedMissions: number;
  pendingDetections: number;
}

export interface DroneDetectionItem {
  id: string;
  type: DetectionType;
  typeLabel: string;
  categoryCode: string;
  confidence: number;
  latitude: number;
  longitude: number;
  altitudeM: number | null;
  note: string | null;
  imageUrl: string | null;
  status: DetectionStatus;
  autoConfirmed: boolean;
  detectedAt: string;
  drone: { code: string; name: string };
  mission: string | null;
  issue: { id: string; trackingCode: string; status: IssueStatus; assignedTeam: { name: string } | null } | null;
  reviewedBy: string | null;
}
