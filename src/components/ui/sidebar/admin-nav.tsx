import { TFunction } from "i18next";
import {
  Blocks,
  Building2,
  ClipboardList,
  IdCard,
  LayoutDashboard,
  ListOrdered,
  Settings2,
  ShieldCheck,
  Syringe,
  Tags,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { NavMain, NavigationLink } from "@/components/ui/sidebar/nav-main";

import { useCareApps } from "@/hooks/useCareApps";

function generateAdminLinks(
  t: TFunction,
  pluginNavItems: NavigationLink[],
): NavigationLink[] {
  const baseUrl = "/admin";
  const links: NavigationLink[] = [
    {
      id: "admin.questionnaires",
      section: t("configuration"),
      name: t("questionnaire_other"),
      url: `${baseUrl}/questionnaires`,
      icon: <ClipboardList />,
    },
    {
      id: "admin.actions",
      name: t("action_configurations"),
      url: `${baseUrl}/actions`,
      icon: <Settings2 />,
    },
    {
      id: "admin.immunization_policies",
      name: t("immunization_policies"),
      url: `${baseUrl}/immunization-policies`,
      icon: <Syringe />,
    },
    {
      id: "admin.valuesets",
      name: t("admin_nav_valuesets"),
      url: `${baseUrl}/valuesets`,
      icon: <ListOrdered />,
    },
    {
      id: "admin.patient_identifier_config",
      name: t("patient_identifier_config"),
      url: `${baseUrl}/patient_identifier_config`,
      icon: <IdCard />,
    },
    {
      id: "admin.tag_config",
      name: t("admin_nav_tag_config"),
      url: `${baseUrl}/tag_config`,
      icon: <Tags />,
    },
    {
      id: "admin.rbac",
      section: t("administration"),
      name: t("admin_nav_rbac"),
      url: `${baseUrl}/rbac`,
      icon: <ShieldCheck />,
      children: [
        {
          id: "admin.rbac.permissions",
          name: t("permissions"),
          url: `${baseUrl}/rbac/permissions`,
        },
        {
          id: "admin.rbac.roles",
          name: t("roles"),
          url: `${baseUrl}/rbac/roles`,
        },
      ],
    },
    {
      id: "admin.organizations",
      name: t("organizations"),
      url: `${baseUrl}/organizations`,
      icon: <Building2 />,
      children: [
        {
          id: "admin.organizations.govt",
          name: t("admin_nav_governance"),
          url: `${baseUrl}/organizations/govt`,
        },
        {
          id: "admin.organizations.suppliers",
          name: t("suppliers"),
          url: `${baseUrl}/organizations/product_supplier`,
        },
        {
          id: "admin.organizations.responsibilities",
          name: t("responsibilities"),
          url: `${baseUrl}/organizations/role`,
        },
      ],
    },
    {
      id: "admin.workspaces",
      name: t("workspaces"),
      url: `${baseUrl}/workspaces`,
      icon: <LayoutDashboard />,
    },
    {
      id: "admin.apps",
      name: t("admin_nav_apps"),
      url: `${baseUrl}/apps`,
      icon: <Blocks />,
    },
    ...pluginNavItems.map((item, index) => ({
      ...item,
      section: index === 0 ? (item.section ?? null) : item.section,
    })),
  ];

  return links;
}

export function AdminNav() {
  const { t } = useTranslation();

  const careApps = useCareApps();
  const pluginNavItems = careApps.flatMap((c) =>
    !c.isLoading && c.adminNavItems ? c.adminNavItems : [],
  ) as NavigationLink[];

  return <NavMain links={generateAdminLinks(t, pluginNavItems)} />;
}
