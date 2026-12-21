import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type {
  Category,
  ContainerDetail,
  ContainerSummary,
  CreateReportResult,
  DetectionStatus,
  DroneDetectionItem,
  DroneItem,
  FieldStatus,
  FieldTask,
  IssueDetail,
  IssueListItem,
  MyReport,
  StaffReportResult,
  TeamDutyStatus,
  TeamSuggestion,
  TeamSuggestionResult,
  TrackResult,
  TriageAnalysis,
  WasteOverview,
  WorkOrderResult,
} from "./types";

export const keys = {
  categories: ["categories"],
  issues: ["issues"],
  issue: (id: string) => ["issue", id],
  suggestions: (id: string) => ["suggestions", id],
  myReports: ["my-reports"],
  track: (code: string) => ["track", code],
  myTasks: ["my-tasks"],
  field: ["field-status"],
  waste: ["waste-overview"],
  containers: ["containers"],
  container: (id: string) => ["container", id],
  drones: ["drones"],
  detections: (s: string) => ["detections", s],
  notifications: ["notifications"],
} as const;

export const useCategories = () =>
  useQuery({ queryKey: keys.categories, queryFn: () => api<{ items: Category[] }>("/public/categories", { anonymous: true }).then((r) => r.items), staleTime: 600_000 });

// ── Vatandaş ──
export const useMyReports = () =>
  useQuery({ queryKey: keys.myReports, queryFn: () => api<{ items: MyReport[] }>("/reports/mine?limit=50").then((r) => r.items) });

export const useTrack = (code: string | null) =>
  useQuery({ queryKey: keys.track(code ?? ""), queryFn: () => api<TrackResult>(`/public/track/${encodeURIComponent(code ?? "")}`, { anonymous: true }), enabled: !!code, retry: false });

export const useTriage = (input: { categoryId: string; text: string; latitude?: number; longitude?: number } | null) =>
  useQuery({
    queryKey: ["triage", input?.categoryId, input?.text, input?.latitude, input?.longitude],
    queryFn: () => api<TriageAnalysis>("/triage/analyze", { body: input }),
    enabled: !!input && input.text.trim().length >= 8,
    staleTime: 60_000,
  });

export function useCreateReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ form, key }: { form: FormData; key: string }) => api<CreateReportResult>("/reports", { form, headers: { "Idempotency-Key": key } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.myReports }),
  });
}

// ── Saha ──
export const useMyTasks = () =>
  useQuery({ queryKey: keys.myTasks, queryFn: () => api<{ items: FieldTask[] }>("/work-orders/mine").then((r) => r.items), refetchInterval: 20_000 });

export const useFieldStatus = () => useQuery({ queryKey: keys.field, queryFn: () => api<FieldStatus>("/field/me") });

export function useSetDuty() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dutyStatus: TeamDutyStatus) => api<FieldStatus>("/field/duty", { body: { dutyStatus } }),
    onSuccess: (d) => qc.setQueryData(keys.field, d),
  });
}

export const sendLocation = (latitude: number, longitude: number, accuracyM?: number) =>
  api<FieldStatus>("/field/location", { body: { latitude, longitude, accuracyM } });

export function useStartTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (t: { id: string; version: number }) => api<WorkOrderResult>(`/work-orders/${t.id}/start`, { body: { expectedVersion: t.version } }),
    onSuccess: (r) => {
      // Yeni sürüm hemen yazılır: "İşe başla"nın ardından hemen kapatılırsa eski sürümle 409 alınmaz
      qc.setQueryData<FieldTask[]>(keys.myTasks, (list) => list?.map((x) => (x.id === r.issue.id ? { ...x, status: r.issue.status, version: r.issue.version } : x)));
      void qc.invalidateQueries({ queryKey: keys.myTasks });
    },
  });
}

export function useResolveTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, form }: { id: string; form: FormData }) => api<WorkOrderResult>(`/work-orders/${id}/resolve`, { form }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.myTasks });
      void qc.invalidateQueries({ queryKey: keys.field });
    },
  });
}

// ── Merkez ──
export const useIssues = () =>
  useQuery({
    queryKey: keys.issues,
    queryFn: () => api<{ items: IssueListItem[]; summary: { total: number; slaBreached: number } }>("/issues?resolvedWithinDays=3&limit=400"),
    refetchInterval: 15_000,
  });

export const useIssue = (id: string) => useQuery({ queryKey: keys.issue(id), queryFn: () => api<IssueDetail>(`/issues/${id}`) });

export const useSuggestions = (id: string, enabled: boolean) =>
  useQuery({ queryKey: keys.suggestions(id), queryFn: () => api<TeamSuggestionResult>(`/work-orders/${id}/team-suggestions`), enabled });

export function useAssign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { issueId: string; teamId: string; version: number }) =>
      api<WorkOrderResult>(`/work-orders/${v.issueId}/assign`, { body: { teamId: v.teamId, expectedVersion: v.version } }),
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: keys.issues });
      void qc.invalidateQueries({ queryKey: keys.issue(v.issueId) });
      void qc.invalidateQueries({ queryKey: keys.suggestions(v.issueId) });
    },
  });
}

export const useWasteOverview = () => useQuery({ queryKey: keys.waste, queryFn: () => api<WasteOverview>("/waste/overview"), refetchInterval: 30_000 });
export const useContainers = () =>
  useQuery({ queryKey: keys.containers, queryFn: () => api<{ items: ContainerSummary[] }>("/waste/containers").then((r) => r.items), refetchInterval: 15_000 });
export const useContainer = (id: string) => useQuery({ queryKey: keys.container(id), queryFn: () => api<ContainerDetail>(`/waste/containers/${id}`) });

export function useDispatchContainer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<StaffReportResult>(`/waste/containers/${id}/dispatch`, { body: {} }),
    onSuccess: (_d, id) => {
      void qc.invalidateQueries({ queryKey: keys.containers });
      void qc.invalidateQueries({ queryKey: keys.container(id) });
      void qc.invalidateQueries({ queryKey: keys.waste });
    },
  });
}

export const useDrones = () => useQuery({ queryKey: keys.drones, queryFn: () => api<{ items: DroneItem[] }>("/drones").then((r) => r.items), refetchInterval: 8_000 });
export const useDetections = (status: DetectionStatus) =>
  useQuery({
    queryKey: keys.detections(status),
    queryFn: () => api<{ items: DroneDetectionItem[] }>(`/drones/detections?status=${status}&limit=60`).then((r) => r.items),
    refetchInterval: 10_000,
  });

export const rankTeams = (categoryId: string, latitude: number, longitude: number) =>
  api<{ suggestions: TeamSuggestion[] }>(`/dispatch/rank?categoryId=${categoryId}&latitude=${latitude}&longitude=${longitude}`).then((r) => r.suggestions);

export function useReviewDetection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; action: "confirm" | "dismiss"; teamId?: string }) =>
      api<unknown>(`/drones/detections/${v.id}/${v.action}`, { body: v.action === "confirm" ? (v.teamId ? { assignTeamId: v.teamId } : {}) : { reason: "Mobil inceleme: yanlış alarm" } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["detections"] });
      void qc.invalidateQueries({ queryKey: keys.drones });
      void qc.invalidateQueries({ queryKey: keys.issues });
    },
  });
}

// ── Ortak ──
export const useNotifications = () =>
  useQuery({
    queryKey: keys.notifications,
    queryFn: () => api<{ items: { id: string; type: string; title: string; body: string; readAt: string | null; createdAt: string }[]; unreadCount: number }>("/notifications?limit=30"),
    refetchInterval: 30_000,
  });
