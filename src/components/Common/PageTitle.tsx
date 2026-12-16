import { ReactNode } from "react";

import { cn } from "@/lib/utils";

import PageHeadTitle from "@/components/Common/PageHeadTitle";

export interface PageTitleProps {
  title: string;
  subtitle?: ReactNode;
  className?: string;
  back?: ReactNode;
  componentRight?: ReactNode;
  actions?: ReactNode;
  isInsidePage?: boolean;
  changePageMetadata?: boolean;
  hideTitleOnPage?: boolean;
}

export default function PageTitle({
  title,
  subtitle,
  className = "",
  back,
  componentRight,
  actions,
  isInsidePage = false,
  changePageMetadata = true,
  hideTitleOnPage,
}: PageTitleProps) {
  return (
    <div className={cn(!isInsidePage && "mb-2 md:mb-4", className)}>
      {changePageMetadata && <PageHeadTitle title={title} />}

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {back}
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-2 *:min-w-0">
              {!hideTitleOnPage && (
                <h2 className="max-w-full text-2xl leading-tight wrap-anywhere">
                  {title}
                </h2>
              )}
              {componentRight}
            </div>
            {!hideTitleOnPage && subtitle && (
              <p className="max-w-2xl text-sm text-gray-500">{subtitle}</p>
            )}
          </div>
        </div>
        {/* Block on mobile so full-width option wrappers can shrink to fit */}
        <div className="empty:hidden md:flex md:shrink-0 md:flex-wrap md:items-center md:justify-end md:gap-2">
          {actions}
        </div>
      </div>
    </div>
  );
}
