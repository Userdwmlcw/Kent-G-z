"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type {
  AppNotification,
  BlindSpotReport,
  CameraCondition,
  CameraDetail,
  CameraSummary,
  StaffReportResult,
  CityHealthReport,
  ContainerDetail,
  ContainerSummary,
  DetectionStatus,
  DroneDetectionItem,
  DroneItem,
  DroneMissionItem,
  MissionPurpose,
  WasteOverview,
  DuplicateSuspect,
  MergeResult,
  MobilityImpact,
  TriageAnalysis,
  TeamSuggestion,
  Category,
  FieldStatus,
  FieldTask,
  IssueDetail,
  IssueListResponse,
  MyReport,
  ResolutionAction,
  TeamDutyStatus,
  TeamItem,
  TeamSuggestionResult,
  TrackResult,
  WorkOrderResult,
} from "./types";

export const queryKeys = {
  categories: ["categories"] as const,
  issues: ["issues"] as const,
  issue: (id: string) => ["issue", id] as const,
  suggestions: (id: string) => ["suggestions", id] as const,
  teams: ["teams"] as const,
  blindSpots: (days: number) => ["blind-spots", days] as const,
  track: (code: string) => ["track", code] as const,
  myReports: ["my-reports"] as const,
  myTasks: ["my-tasks"] as const,
  fieldStatus: ["field-status"] as const,
  notifications: ["notifications"] as const,
  cameras: ["cameras"] as const,
  duplicates: (id: string) => ["duplicates", id] as const,
  cityHealth: (days: number) => ["city-health", days] as const,
  wasteOverview: ["waste-overview"] as const,
  containers: ["containers"] as const,
  container: (id: string) => ["container", id] as const,
  drones: ["drones"] as const,
  detections: (status: string) => ["detections", status] as const,
  missions: ["missions"] as const,
  triage: (key: string) => ["triage", key] as const,
  camera: (id: string) => ["camera", id] as const,
  rank: (categoryId: string, lat: number, lng: number) => ["rank", categoryId, lat.toFixed(5), lng.toFixed(5)] as const,
};

/** Canlı akış yenileme aralığı */
export const LIVE_INTERVAL_MS = 15_000;

export function useCategories() {
  return useQuery({
    queryKey: queryKeys.categories,
    queryFn: () => api<{ items: Category[] }>("/public/categories", { anonymous: true }).then((r) => r.items),
    staleTime: 10 * 60_000,
  });
}

export function useIssues(enabled = true) {
  return useQuery({
    queryKey: queryKeys.issues,
    queryFn: () => api<IssueListResponse>("/issues?resolvedWithinDays=14&limit=1500"),
    refetchInterval: LIVE_INTERVAL_MS,
    enabled,
  });
}

export function useIssue(id: string | null) {
  return useQuery({
    queryKey: queryKeys.issue(id ?? ""),
    queryFn: () => api<IssueDetail>(`/issues/${id}`),
    enabled: id !== null,
  });
}

export function useTeamSuggestions(id: string | null, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.suggestions(id ?? ""),
    queryFn: () => api<TeamSuggestionResult>(`/work-orders/${id}/team-suggestions`),
    enabled: id !== null && enabled,
    refetchInterval: 60_000,
  });
}

export function useTeams(enabled = true) {
  return useQuery({
    queryKey: queryKeys.teams,
    queryFn: () => api<{ items: TeamItem[] }>("/teams").then((r) => r.items),
    refetchInterval: 30_000,
    enabled,
  });
}

export function useBlindSpots(days: number, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.blindSpots(days),
    queryFn: () => api<BlindSpotReport>(`/analytics/blind-spots?days=${days}&resolution=9&minScore=35&limit=20`),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useTrack(code: string | null) {
  return useQuery({
    queryKey: queryKeys.track(code ?? ""),
    queryFn: () => api<TrackResult>(`/public/track/${encodeURIComponent(code ?? "")}`, { anonymous: true }),
    enabled: code !== null,
    retry: false,
  });
}

export function useMyReports(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.myReports,
    queryFn: () => api<{ items: MyReport[]; nextCursor: string | null }>("/reports/mine?limit=50").then((r) => r.items),
    enabled,
  });
}

export function useMyTasks(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.myTasks,
    queryFn: () => api<{ items: FieldTask[] }>("/work-orders/mine").then((r) => r.items),
    enabled,
    refetchInterval: 30_000,
  });
}

export function useFieldStatus(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.fieldStatus,
    queryFn: () => api<FieldStatus>("/field/me"),
    enabled,
  });
}

export function useNotifications(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.notifications,
    queryFn: () => api<{ items: AppNotification[]; unreadCount: number }>("/notifications?limit=20"),
    enabled,
    refetchInterval: 30_000,
  });
}

export function useAssignTeam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { issueId: string; teamId: string; note?: string; expectedVersion: number }) =>
      api<WorkOrderResult>(`/work-orders/${input.issueId}/assign`, {
        body: { teamId: input.teamId, note: input.note || undefined, expectedVersion: input.expectedVersion },
      }),
    onSuccess: (_data, input) => {
      void qc.invalidateQueries({ queryKey: queryKeys.issues });
      void qc.invalidateQueries({ queryKey: queryKeys.issue(input.issueId) });
      void qc.invalidateQueries({ queryKey: queryKeys.suggestions(input.issueId) });
      void qc.invalidateQueries({ queryKey: queryKeys.teams });
    },
  });
}

export function useStartTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (task: { id: string; version: number }) =>
      api<WorkOrderResult>(`/work-orders/${task.id}/start`, { body: { expectedVersion: task.version } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.myTasks });
      void qc.invalidateQueries({ queryKey: queryKeys.fieldStatus });
    },
  });
}

export function useResolveTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      id: string;
      version: number;
      note: string;
      afterPhotos: File[];
      beforePhotos: File[];
      actions: ResolutionAction[];
    }) => {
      const form = new FormData();
      form.set("resolutionNote", input.note);
      if (input.actions.length > 0) form.set("actions", input.actions.join(","));
      form.set("expectedVersion", String(input.version));
      input.afterPhotos.forEach((f) => form.append("afterPhotos", f, f.name));
      input.beforePhotos.forEach((f) => form.append("beforePhotos", f, f.name));
      return api<WorkOrderResult>(`/work-orders/${input.id}/resolve`, { method: "POST", form });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.myTasks });
      void qc.invalidateQueries({ queryKey: queryKeys.fieldStatus });
    },
  });
}

export function useSetDuty() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dutyStatus: TeamDutyStatus) => api<FieldStatus>("/field/duty", { body: { dutyStatus } }),
    onSuccess: (data) => qc.setQueryData(queryKeys.fieldStatus, data),
  });
}

// ── Kamera izleme ──────────────────────────────────────────────────

export function useCameras(enabled = true) {
  return useQuery({
    queryKey: queryKeys.cameras,
    queryFn: () => api<{ items: CameraSummary[] }>("/cameras").then((r) => r.items),
    enabled,
    refetchInterval: 30_000,
  });
}

export function useCamera(id: string | null) {
  return useQuery({
    queryKey: queryKeys.camera(id ?? ""),
    queryFn: () => api<CameraDetail>(`/cameras/${id}`),
    enabled: id !== null,
    refetchInterval: 30_000,
  });
}

export function useAddObservation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { cameraId: string; condition: CameraCondition; note?: string }) =>
      api<{ id: string }>(`/cameras/${input.cameraId}/observations`, {
        body: { condition: input.condition, note: input.note || undefined },
      }),
    onSuccess: (_d, input) => {
      void qc.invalidateQueries({ queryKey: queryKeys.cameras });
      void qc.invalidateQueries({ queryKey: queryKeys.camera(input.cameraId) });
    },
  });
}

/** Henüz açılmamış rapor için ekip sıralaması */
export function useDispatchRank(categoryId: string | null, point: { latitude: number; longitude: number } | null) {
  return useQuery({
    queryKey: queryKeys.rank(categoryId ?? "", point?.latitude ?? 0, point?.longitude ?? 0),
    queryFn: () =>
      api<{ suggestions: TeamSuggestion[] }>(
        `/dispatch/rank?categoryId=${categoryId}&latitude=${point?.latitude}&longitude=${point?.longitude}`,
      ).then((r) => r.suggestions),
    enabled: categoryId !== null && point !== null,
  });
}

export function useStaffReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (form: FormData) => api<StaffReportResult>("/operations/reports", { method: "POST", form }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.issues });
      void qc.invalidateQueries({ queryKey: queryKeys.cameras });
      void qc.invalidateQueries({ queryKey: queryKeys.teams });
    },
  });
}

// ── Akıllı sınıflandırma ──────────────────────────────────────────

export interface TriageRequest {
  categoryId: string;
  text: string;
  latitude?: number;
  longitude?: number;
  mobilityImpact?: MobilityImpact;
}

/** Bildirim formunda canlı ön değerlendirme (metin değiştikçe, gecikmeli) */
export function useTriage(input: TriageRequest | null) {
  return useQuery({
    queryKey: queryKeys.triage(JSON.stringify(input)),
    queryFn: () => api<TriageAnalysis>("/triage/analyze", { body: input }),
    enabled: input !== null,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
}

export function useDuplicateSuspects(issueId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.duplicates(issueId ?? ""),
    queryFn: () => api<{ items: DuplicateSuspect[] }>(`/issues/${issueId}/duplicates`).then((r) => r.items),
    enabled: issueId !== null && enabled,
  });
}

export function useMergeIssue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { sourceId: string; targetId: string }) =>
      api<MergeResult>(`/issues/${input.sourceId}/merge`, { body: { targetIssueId: input.targetId } }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: queryKeys.issues });
      void qc.invalidateQueries({ queryKey: queryKeys.issue(r.target.id) });
      void qc.invalidateQueries({ queryKey: queryKeys.issue(r.source.id) });
    },
  });
}

// ── Kent Sağlığı Raporu ───────────────────────────────────────────

export function useCityHealth(days: number) {
  return useQuery({
    queryKey: queryKeys.cityHealth(days),
    queryFn: () => api<CityHealthReport>(`/analytics/city-health?days=${days}`),
    staleTime: 5 * 60_000,
    placeholderData: (prev) => prev,
  });
}

// ── Akıllı atık yönetimi ──────────────────────────────────────────

export function useWasteOverview() {
  return useQuery({ queryKey: queryKeys.wasteOverview, queryFn: () => api<WasteOverview>("/waste/overview"), refetchInterval: 30_000 });
}

export function useContainers() {
  return useQuery({
    queryKey: queryKeys.containers,
    queryFn: () => api<{ items: ContainerSummary[] }>("/waste/containers").then((r) => r.items),
    refetchInterval: 15_000,
  });
}

export function useContainer(id: string | null) {
  return useQuery({
    queryKey: queryKeys.container(id ?? ""),
    queryFn: () => api<ContainerDetail>(`/waste/containers/${id}`),
    enabled: id !== null,
    refetchInterval: 15_000,
  });
}

export function useDispatchContainer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; teamId?: string }) =>
      api<StaffReportResult>(`/waste/containers/${input.id}/dispatch`, { body: input.teamId ? { teamId: input.teamId } : {} }),
    onSuccess: (_r, input) => {
      void qc.invalidateQueries({ queryKey: queryKeys.containers });
      void qc.invalidateQueries({ queryKey: queryKeys.container(input.id) });
      void qc.invalidateQueries({ queryKey: queryKeys.wasteOverview });
    },
  });
}

// ── Drone gözetimi ────────────────────────────────────────────────

export function useDrones() {
  return useQuery({
    queryKey: queryKeys.drones,
    queryFn: () => api<{ items: DroneItem[] }>("/drones").then((r) => r.items),
    refetchInterval: 4_000,
  });
}

export function useDetections(status: DetectionStatus | "ALL") {
  return useQuery({
    queryKey: queryKeys.detections(status),
    queryFn: () => api<{ items: DroneDetectionItem[] }>(`/drones/detections?status=${status}&limit=80`).then((r) => r.items),
    refetchInterval: 8_000,
  });
}

export function useMissions() {
  return useQuery({
    queryKey: queryKeys.missions,
    queryFn: () => api<{ items: DroneMissionItem[] }>("/drones/missions").then((r) => r.items),
    refetchInterval: 15_000,
  });
}

function invalidateDrones(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ["detections"] });
  void qc.invalidateQueries({ queryKey: queryKeys.drones });
  void qc.invalidateQueries({ queryKey: queryKeys.issues });
}

export function useConfirmDetection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; assignTeamId?: string }) =>
      api<StaffReportResult>(`/drones/detections/${input.id}/confirm`, { body: input.assignTeamId ? { assignTeamId: input.assignTeamId } : {} }),
    onSuccess: () => invalidateDrones(qc),
  });
}

export function useDismissDetection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; reason?: string }) =>
      api<{ id: string }>(`/drones/detections/${input.id}/dismiss`, { body: input.reason ? { reason: input.reason } : {} }),
    onSuccess: () => invalidateDrones(qc),
  });
}

export function usePlanMission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { droneId: string; name: string; purpose: MissionPurpose; waypoints: Array<{ latitude: number; longitude: number }> }) =>
      api<DroneMissionItem>("/drones/missions", { body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.missions });
      void qc.invalidateQueries({ queryKey: queryKeys.drones });
    },
  });
}
