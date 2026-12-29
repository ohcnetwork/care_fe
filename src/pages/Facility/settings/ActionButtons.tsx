import { useTranslation } from "react-i18next";

import CareIcon from "@/CAREUI/icons/CareIcon";

import { ButtonHrefLink } from "@/components/Common/ButtonHrefLink";

interface ActionButtonsProps {
  editPath?: string;
  viewPath: string;
}

export function ActionButtons({ editPath, viewPath }: ActionButtonsProps) {
  const { t } = useTranslation();

  return (
    <>
      <ButtonHrefLink
        variant="outline"
        size="sm"
        className="w-19 h-9 lg:h-8"
        href={viewPath}
      >
        <CareIcon icon="l-eye" className="size-5 text-xl" />
        {t("view")}
      </ButtonHrefLink>
      {editPath && (
        <ButtonHrefLink
          variant="outline"
          size="sm"
          className="w-19 h-9 lg:h-8"
          href={editPath}
        >
          <CareIcon icon="l-edit" className="size-5 text-sm" />
          {t("edit")}
        </ButtonHrefLink>
      )}
    </>
  );
}
