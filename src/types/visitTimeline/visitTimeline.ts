import { UserReadMinimal } from "@/types/user/user";

export type VisitTimelineEventType =
  | "appointment"
  | "token"
  | "encounter"
  | "location"
  | "service_request"
  | "specimen"
  | "diagnostic_report";

export interface VisitTimelineEvent {
  type: VisitTimelineEventType;
  status: string;
  at: string;
  detail: string | null;
  user: UserReadMinimal | null;
}

export interface VisitTimelineDuration {
  type: "waiting" | "consultation" | "visit" | "turnaround";
  start: string;
  end: string;
  minutes: number;
  detail: string | null;
}

export interface VisitTimelineRead {
  events: VisitTimelineEvent[];
  durations: VisitTimelineDuration[];
}
