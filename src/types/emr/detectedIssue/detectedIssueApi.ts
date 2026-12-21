import { HttpMethod, PaginatedResponse, Type } from "@/Utils/request/types";

import {
  DetectedIssueCreate,
  DetectedIssueMitigation,
  DetectedIssueMitigationCreate,
  DetectedIssueMitigationUpdate,
  DetectedIssueRead,
  DetectedIssueResource,
  DetectedIssueResourceCreate,
  DetectedIssueResourceLookup,
  DetectedIssueRetrieve,
  DetectedIssueUpdate,
  ResolvedDetectedIssueResource,
} from "./detectedIssue";

export default {
  /** Requires the `encounter` query param: issues are listed per encounter. */
  list: {
    path: "/api/v1/patient/{patientId}/detected_issue/",
    method: HttpMethod.GET,
    TRes: Type<PaginatedResponse<DetectedIssueRead>>(),
  },
  get: {
    path: "/api/v1/patient/{patientId}/detected_issue/{issueId}/",
    method: HttpMethod.GET,
    TRes: Type<DetectedIssueRetrieve>(),
  },
  create: {
    path: "/api/v1/patient/{patientId}/detected_issue/",
    method: HttpMethod.POST,
    TBody: Type<DetectedIssueCreate>(),
    TRes: Type<DetectedIssueRetrieve>(),
  },
  update: {
    path: "/api/v1/patient/{patientId}/detected_issue/{issueId}/",
    method: HttpMethod.PATCH,
    TBody: Type<DetectedIssueUpdate>(),
    TRes: Type<DetectedIssueRetrieve>(),
  },
  /**
   * The issues of an encounter that link any of up to 100 records of one
   * type, in every status. A read, although the ids travel in the body.
   */
  byResources: {
    path: "/api/v1/patient/{patientId}/detected_issue/by_resources/",
    method: HttpMethod.POST,
    TBody: Type<DetectedIssueResourceLookup>(),
    TRes: Type<{ results: DetectedIssueRetrieve[] }>(),
  },
} as const;

export const detectedIssueMitigationApi = {
  create: {
    path: "/api/v1/patient/{patientId}/detected_issue/{issueId}/mitigations/",
    method: HttpMethod.POST,
    TBody: Type<DetectedIssueMitigationCreate>(),
    TRes: Type<DetectedIssueMitigation>(),
  },
  update: {
    path: "/api/v1/patient/{patientId}/detected_issue/{issueId}/mitigations/{mitigationId}/",
    method: HttpMethod.PUT,
    TBody: Type<DetectedIssueMitigationUpdate>(),
    TRes: Type<DetectedIssueMitigation>(),
  },
} as const;

export const detectedIssueResourceApi = {
  create: {
    path: "/api/v1/patient/{patientId}/detected_issue/{issueId}/resources/",
    method: HttpMethod.POST,
    TBody: Type<DetectedIssueResourceCreate>(),
    TRes: Type<DetectedIssueResource>(),
  },
  delete: {
    path: "/api/v1/patient/{patientId}/detected_issue/{issueId}/resources/{resourceId}/",
    method: HttpMethod.DELETE,
    TRes: Type<void>(),
  },
  /** The linked record, as far as the issue lets this user read it. */
  resolve: {
    path: "/api/v1/patient/{patientId}/detected_issue/{issueId}/resources/{resourceId}/resolve/",
    method: HttpMethod.GET,
    TRes: Type<ResolvedDetectedIssueResource>(),
  },
} as const;
