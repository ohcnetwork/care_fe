import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { formatPhoneNumberIntl } from "react-phone-number-input";

import { navigate } from "@/lib/router/navigate";
import { cn } from "@/lib/utils";

import CareIcon from "@/CAREUI/icons/CareIcon";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

import { Avatar } from "@/components/Common/Avatar";
import RelativeDateTooltip from "@/components/Common/RelativeDateTooltip";

import useAuthUser from "@/hooks/useAuthUser";

import { formatName, isUserOnline } from "@/Utils/utils";
import { UserRead, UserReadMinimal } from "@/types/user/user";
import { Bot } from "lucide-react";

import { useRouteParams } from "@/hooks/useRouteParams";

interface UserCardProps {
  user: UserReadMinimal;
  roleName?: string;
  actions?: React.ReactNode;
  editRoleAction?: React.ReactNode;
  facility?: string;
  isServiceAccount?: boolean;
}

export const UserStatusIndicator = ({
  user,
  addPadding = false,
  className = "",
}: {
  // is_service_account is only returned by the user retrieve API
  user: UserReadMinimal & Partial<Pick<UserRead, "is_service_account">>;
  className?: string;
  addPadding?: boolean;
}) => {
  const authUser = useAuthUser();
  const isAuthUser = user.id === authUser.id;
  const { t } = useTranslation();

  return (
    <span className={cn(addPadding ? "px-3 py-1" : "py-px", className)}>
      {user.is_service_account ? (
        <Badge variant="secondary" className="whitespace-nowrap">
          <Bot className="size-4" />
          <span>{t("service_account")}</span>
        </Badge>
      ) : isUserOnline(user) || isAuthUser ? (
        <Badge variant="primary" className="whitespace-nowrap">
          <span className="inline-block size-2 shrink-0 rounded-full bg-green-500" />
          <span>{t("online")}</span>
        </Badge>
      ) : user.last_login ? (
        <Badge variant="yellow" className="whitespace-nowrap">
          <span className="inline-block size-2 shrink-0 rounded-full bg-yellow-500" />
          <RelativeDateTooltip date={user.last_login} />
        </Badge>
      ) : (
        <Badge variant="secondary" className="whitespace-nowrap">
          <span className="inline-block size-2 shrink-0 rounded-full bg-gray-500" />
          <span className="hidden lg:inline">{t("never_logged_in")}</span>
          <span className="lg:hidden">{t("never")}</span>
        </Badge>
      )}
    </span>
  );
};
export function UserCard(props: UserCardProps) {
  const {
    user,
    editRoleAction,
    roleName,
    facility,
    actions,
    isServiceAccount,
  } = props;

  const { t } = useTranslation();
  const responsibilities = user.role_orgs ?? [];
  const visibleResponsibilities = responsibilities.slice(0, 2);
  const hiddenResponsibilities = responsibilities.slice(2);
  const detailsLink = facility ? (
    <Link
      to="/facility/$facilityId/users/$username"
      params={{ facilityId: facility, username: user.username }}
    />
  ) : (
    <Link to="/users/$username" params={{ username: user.username }} />
  );
  const handleExit = () => {
    if (facility) {
      navigate({
        to: "/facility/$facilityId/users/$username",
        params: {
          facilityId: facility,
          username: user.username,
        },
      });
    } else {
      navigate({
        to: "/users/$username",
        params: { username: user.username },
      });
    }
  };
  return (
    <Card key={user.id} className={cn("h-full", user.deleted && "opacity-60")}>
      <CardContent className="p-4 flex flex-col h-full justify-between">
        <div className="flex items-start gap-3">
          {!isServiceAccount && (
            <Avatar
              name={formatName(user, true)}
              imageUrl={user.profile_picture_url}
              className="h-12 w-12 sm:h-14 sm:w-14 text-xl sm:text-2xl shrink-0"
            />
          )}

          <div className="flex flex-col min-w-0 flex-1">
            <div className="flex flex-col gap-1">
              <div className="flex items-start justify-between">
                <h1 className="text-base font-bold wrap-break-word pr-2">
                  {formatName(user)}
                </h1>
                {!isServiceAccount && (
                  <span className="text-sm text-gray-500">
                    <UserStatusIndicator user={user} />
                  </span>
                )}
              </div>
              <span className="text-sm text-gray-500 mr-2 wrap-break-word">
                {user.username}
              </span>
            </div>
            {(roleName || editRoleAction) && (
              <div
                className={cn(
                  "mt-2 -ml-12 sm:ml-0 flex items-center gap-1.5 text-sm",
                  isServiceAccount && "ml-0",
                )}
              >
                {roleName && <span className="text-gray-500">{roleName}</span>}
                {editRoleAction}
              </div>
            )}
            {visibleResponsibilities.length > 0 && (
              <ul
                aria-label={t("role_organizations")}
                className="mt-3 flex flex-wrap items-center gap-1.5"
              >
                {visibleResponsibilities.map((membership) => (
                  <li key={membership.id} className="min-w-0 max-w-full">
                    <Badge
                      variant="secondary"
                      size="sm"
                      className="max-w-full"
                      title={membership.organization.name}
                    >
                      <span className="truncate">
                        {membership.organization.name}
                      </span>
                    </Badge>
                  </li>
                ))}
                {hiddenResponsibilities.length > 0 && (
                  <li>
                    <Badge
                      render={detailsLink}
                      variant="outline"
                      size="sm"
                      className="hit-area-y-3 overflow-visible text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                      title={hiddenResponsibilities
                        .map((membership) => membership.organization.name)
                        .join(", ")}
                    >
                      +
                      {t("count_more", {
                        count: hiddenResponsibilities.length,
                      })}
                    </Badge>
                  </li>
                )}
              </ul>
            )}
          </div>
        </div>
        <div className="mt-2 -mx-2 -mb-2 sm:-mx-4 sm:-mb-4 rounded-md py-4 px-4 bg-gray-50 flex justify-end gap-2">
          {!user.deleted ? (
            <>
              {actions}
              <Button variant="outline" size="sm" onClick={handleExit}>
                <CareIcon icon="l-arrow-up-right" className="text-lg mr-1" />
                <span>{t("see_details")}</span>
              </Button>
            </>
          ) : (
            <div className="bg-gray-200 rounded-md px-2 py-1 text-sm inline-block">
              <CareIcon icon="l-archive" className="mr-2" />
              {t("archived")}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
export const UserGrid = ({ users }: { users?: UserReadMinimal[] }) => {
  const facilityId = useRouteParams("/facility/:facilityId").facilityId!;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
      {users?.map((user) => (
        <UserCard facility={facilityId} key={user.id} user={user} />
      ))}
    </div>
  );
};

const UserListHeader = () => {
  const { t } = useTranslation();

  return (
    <thead>
      <tr className="bg-gray-50 text-sm font-medium text-gray-500">
        <th className="px-4 py-3 text-left">{t("name")}</th>
        <th className="w-32 px-10 py-3 text-left">{t("status")}</th>
        <th className="px-4 py-3 text-left">{t("contact_number")}</th>
      </tr>
    </thead>
  );
};

const UserListRow = ({ user }: { user: UserReadMinimal }) => {
  const facilityId = useRouteParams("/facility/:facilityId").facilityId!;
  const { t } = useTranslation();

  return (
    <tr
      key={`usr_${user.id}`}
      id={`usr_${user.id}`}
      className="hover:bg-gray-50"
    >
      <td className="px-4 py-4 lg:pr-20">
        <div className="flex items-center gap-3">
          <Avatar
            imageUrl={
              "profile_picture_url" in user ? user.profile_picture_url : ""
            }
            name={formatName(user, true) ?? ""}
            className="size-10 text-lg"
          />
          <div className="flex flex-col">
            <h1 id={`name-${user.username}`} className="text-sm font-medium">
              {formatName(user)}
            </h1>
            <span
              id={`username-${user.username}`}
              className="text-xs text-gray-500"
            >
              {user.username}
            </span>
          </div>
        </div>
      </td>
      <td className="flex-0 px-6 py-4">
        <UserStatusIndicator user={user} addPadding />
      </td>
      <td id="contact" className="px-4 py-4 text-sm whitespace-nowrap">
        {user.phone_number ? formatPhoneNumberIntl(user.phone_number) : "-"}
      </td>
      <td className="px-4 py-4">
        <Button
          asChild
          id={`see-details-${user.username}`}
          variant="outline"
          size="sm"
        >
          <Link
            to="/facility/$facilityId/users/$username"
            params={{ facilityId, username: user.username }}
          >
            <CareIcon icon="l-arrow-up-right" className="text-lg mr-1" />
            <span>{t("see_details")}</span>
          </Link>
        </Button>
      </td>
    </tr>
  );
};
export const UserList = ({ users }: { users?: UserReadMinimal[] }) => {
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="relative min-w-full divide-y divide-gray-200">
        <UserListHeader />
        <tbody className="divide-y divide-gray-200 bg-white">
          {users?.map((user) => (
            <UserListRow key={user.id} user={user} />
          ))}
        </tbody>
      </table>
    </div>
  );
};
interface UserListAndCardViewProps {
  users: UserReadMinimal[];
  activeTab: "card" | "list";
}

export default function UserListAndCardView({
  users,
  activeTab,
}: UserListAndCardViewProps) {
  const { t } = useTranslation();

  return (
    <>
      {users.length > 0 ? (
        <>
          {activeTab === "card" ? (
            <UserGrid users={users} />
          ) : (
            <UserList users={users} />
          )}
        </>
      ) : (
        <div className="h-full space-y-2 rounded-lg bg-white p-7 shadow-sm">
          <div className="flex w-full items-center justify-center text-xl font-bold text-secondary-500">
            {t("no_users_found")}
          </div>
        </div>
      )}
    </>
  );
}
