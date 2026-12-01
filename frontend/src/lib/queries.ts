"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type {
  AppNotification,
  BlindSpotReport,
  Category,
  FieldStatus,
  FieldTask,
  IssueDetail,
  IssueListResponse,
  MyReport,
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
    mutationFn: (input: { id: string; version: number; note: string; afterPhotos: File[]; beforePhotos: File[] }) => {
      const form = new FormData();
      form.set("resolutionNote", input.note);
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
