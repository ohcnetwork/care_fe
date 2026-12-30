import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { useBatchRequest } from "@/Utils/request/batch";
import {
  ServiceRequestReadSpec,
  Status,
} from "@/types/emr/serviceRequest/serviceRequest";
import {
  SpecimenFromDefinitionCreate,
  SpecimenStatus,
} from "@/types/emr/specimen/specimen";
import specimenApi from "@/types/emr/specimen/specimenApi";
import {
  specimenCollectionDefaults,
  type SpecimenDefinitionRead,
} from "@/types/emr/specimenDefinition/specimenDefinition";

export function createDraftPayload(
  requirement: SpecimenDefinitionRead,
): SpecimenFromDefinitionCreate {
  return {
    specimen_definition: requirement.id,
    specimen: {
      status: SpecimenStatus.draft,
      specimen_type: requirement.type_collected,
      accession_identifier: "",
      received_time: null,
      collection: {
        ...specimenCollectionDefaults(requirement.collection),
        collector: null,
        collected_date_time: null,
        procedure: null,
        fasting_status_codeable_concept: null,
        fasting_status_duration: null,
      },
      processing: [],
      condition: [],
      note: null,
    },
  };
}

interface ServiceRequestSpecimensOptions {
  disableEdit: boolean;
  request: ServiceRequestReadSpec;
  requirements: SpecimenDefinitionRead[];
  facilityId: string;
  serviceRequestId: string;
}

export function useServiceRequestSpecimens({
  disableEdit,
  request,
  requirements,
  facilityId,
  serviceRequestId,
}: ServiceRequestSpecimensOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [isQRCodeSheetOpen, setIsQRCodeSheetOpen] = useState(false);
  const invalidateRequest = () => {
    queryClient.invalidateQueries({
      queryKey: ["serviceRequest", facilityId, serviceRequestId],
    });
  };
  const { mutate: executeBatch, isPending: isPrintingAllQRCodes } =
    useBatchRequest({
      onSuccess: () => {
        invalidateRequest();
        setIsQRCodeSheetOpen(true);
      },
      onError: () => toast.error(t("specimen_draft_create_error")),
    });
  const hasActiveSpecimen = (requirement: SpecimenDefinitionRead) =>
    request.specimens.some(
      (specimen) =>
        specimen.specimen_definition?.id === requirement.id &&
        (specimen.status === SpecimenStatus.available ||
          specimen.status === SpecimenStatus.draft),
    );
  const preparePrintAllQRCodes = () => {
    const missingDraftDefinitions =
      disableEdit || request.status === Status.completed
        ? []
        : requirements.filter((requirement) => !hasActiveSpecimen(requirement));
    if (!missingDraftDefinitions.length) {
      setIsQRCodeSheetOpen(true);
      return;
    }
    executeBatch(
      missingDraftDefinitions.map((requirement, index) => ({
        api: specimenApi.createSpecimenFromDefinition,
        pathParams: { facilityId, serviceRequestId },
        referenceId: `create_specimen_${index}`,
        body: createDraftPayload(requirement),
      })),
    );
  };
  return {
    isQRCodeSheetOpen,
    setIsQRCodeSheetOpen,
    isPrintingAllQRCodes,
    preparePrintAllQRCodes,
  };
}
