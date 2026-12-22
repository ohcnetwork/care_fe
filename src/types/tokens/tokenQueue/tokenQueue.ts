import { SchedulableResourceType } from "@/types/scheduling/schedule";
import { TokenStatus } from "@/types/tokens/token/token";
import { UserReadMinimal } from "@/types/user/user";

export interface TokenQueue {
  id: string;
  name: string;
  date: string;
  is_primary: boolean;
}

export interface TokenQueueCreate extends Omit<
  TokenQueue,
  "id" | "is_primary"
> {
  resource_type: SchedulableResourceType;
  resource_id: string;
}

export interface TokenQueueRead extends TokenQueue {
  system_generated: boolean;
}

export interface TokenQueueUpdate {
  name: string;
}

export interface TokenQueueRetrieveSpec extends TokenQueueRead {
  created_by: UserReadMinimal;
  updated_by: UserReadMinimal;
}

export interface TokenWaitTime {
  token: string;
  position: number;
  estimated_wait_minutes: number;
  expected_at: string;
}

/** The times are null and `tokens` is empty for a queue of another day. */
export interface TokenQueueWaitTimes {
  calculated_at: string | null;
  service_minutes: number | null;
  service_points: number | null;
  next_token_wait_minutes: number | null;
  average_wait_minutes: number | null;
  tokens: TokenWaitTime[];
}

export interface TokenQueueSummary {
  [categoryName: string]: {
    [status in TokenStatus]: number;
  };
}
