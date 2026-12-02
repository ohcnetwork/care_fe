import { callApi } from "@/Utils/request/query";
import { HTTPError } from "@/Utils/request/types";
import type { QuestionnaireRead } from "@/types/questionnaire/questionnaire";
import questionnaireApi from "@/types/questionnaire/questionnaireApi";
import {
  WORKSPACE_SURFACE_PAGES_KEY,
  WORKSPACE_SURFACES,
  type WorkspaceSurface,
} from "@/types/workspace/encounterWorkspace";
import type { WorkspaceTemplate } from "@/types/workspace/workspace";

export interface UnlinkedFormSection {
  surface: WorkspaceSurface;
  tab: string;
  section?: string;
}

/** Raised when a section's form is missing here and its slug names no single form. */
export class UnlinkedFormsError extends Error {
  constructor(
    message: string,
    readonly sections: UnlinkedFormSection[],
  ) {
    super(message);
  }
}

interface ResponsesSection extends UnlinkedFormSection {
  config: Record<string, unknown> & { questionnaire: string };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function responsesSections(template: WorkspaceTemplate) {
  const sections: ResponsesSection[] = [];
  for (const surface of WORKSPACE_SURFACES) {
    const pages = template[WORKSPACE_SURFACE_PAGES_KEY[surface]];
    if (!Array.isArray(pages)) continue;
    for (const page of pages) {
      if (!isRecord(page) || !Array.isArray(page.columns)) continue;
      for (const column of page.columns) {
        if (!isRecord(column) || !Array.isArray(column.widgets)) continue;
        for (const widget of column.widgets) {
          if (
            isRecord(widget) &&
            widget.type === "questionnaire_responses" &&
            isRecord(widget.config) &&
            typeof widget.config.questionnaire === "string"
          ) {
            sections.push({
              surface,
              tab: String(page.title ?? page.key),
              section:
                typeof widget.title === "string" ? widget.title : undefined,
              config: widget.config as ResponsesSection["config"],
            });
          }
        }
      }
    }
  }
  return sections;
}

/**
 * Points responses sections whose form does not exist on this instance (a
 * workspace copied from another one) at the form with the saved slug.
 */
export async function relinkResponseForms(
  template: WorkspaceTemplate,
  facilityId?: string,
) {
  const linked = structuredClone(template);
  const sections = responsesSections(linked);
  const missing = new Set<string>();
  await Promise.all(
    [...new Set(sections.map((section) => section.config.questionnaire))].map(
      async (id) => {
        try {
          await callApi(questionnaireApi.get, {
            pathParams: { id },
            silent: true,
          });
        } catch (error) {
          // A 404 means the form is not here; without access (403) the
          // responses are still listed by id. Any other failure stops the save.
          if (error instanceof HTTPError && error.status === 404)
            missing.add(id);
          else if (!(error instanceof HTTPError && error.status === 403))
            throw error;
        }
      },
    ),
  );

  const formsBySlug = new Map<string, Promise<QuestionnaireRead[]>>();
  const findBySlug = (slug: string) => {
    let forms = formsBySlug.get(slug);
    if (!forms) {
      forms = callApi(questionnaireApi.list, {
        queryParams: {
          slug,
          subject_type: "encounter",
          status: "active",
          limit: 2,
          ...(facilityId
            ? { facility_or_instance: facilityId }
            : { auth_context: "instance" }),
        },
        silent: true,
      }).then((response) => response.results);
      formsBySlug.set(slug, forms);
    }
    return forms;
  };

  const unlinked: UnlinkedFormSection[] = [];
  for (const section of sections) {
    if (!missing.has(section.config.questionnaire)) continue;
    const slug =
      typeof section.config.questionnaire_slug === "string"
        ? section.config.questionnaire_slug.trim()
        : "";
    const forms = slug ? await findBySlug(slug) : [];
    if (forms.length === 1) {
      section.config.questionnaire = forms[0].id;
      section.config.questionnaire_slug = forms[0].slug;
    } else {
      unlinked.push({
        surface: section.surface,
        tab: section.tab,
        section: section.section,
      });
    }
  }
  return { template: linked, unlinked };
}
