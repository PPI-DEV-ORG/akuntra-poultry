import * as React from "react";
import { useApp } from "@/store/app-store";
import { useBreakpoint } from "@/hooks/use-breakpoint";

import { ExecutiveDashboard } from "@/modules/dashboard/components/executive-dashboard";
import { SalesDashboard } from "@/modules/dashboard/components/sales-dashboard";
import { PmDashboard } from "@/modules/dashboard/components/pm-dashboard";
import { TeknisiDashboard } from "@/modules/dashboard/components/teknisi-dashboard";
import { ProcurementDashboard } from "@/modules/dashboard/components/procurement-dashboard";
import { FinanceDashboard } from "@/modules/dashboard/components/finance-dashboard";
import { HrDashboard } from "@/modules/dashboard/components/hr-dashboard";
import { GudangDashboard } from "@/modules/dashboard/components/gudang-dashboard";
import { SeDashboard } from "@/modules/dashboard/components/se-dashboard";
import { KandangDashboard } from "@/modules/dashboard/components/kandang-dashboard";
import { CustomRoleDashboard } from "@/modules/dashboard/components/custom-role-dashboard";

export default function DashboardScreen() {
  const { user, data, approvals, decide } = useApp();
  const { isMobile } = useBreakpoint();
  const [now] = React.useState(() => Date.now());

  if (!user) return null;

  const role = user.role;

  let content: React.ReactNode;
  if (role === "super_admin" || role === "admin" || role === "bos") {
    content = (
      <ExecutiveDashboard
        user={user}
        data={data}
        approvals={approvals}
        decide={decide}
        isMobile={isMobile}
      />
    );
  } else if (role === "sales") {
    content = <SalesDashboard user={user} data={data} isMobile={isMobile} />;
  } else if (role === "pm") {
    content = <PmDashboard user={user} data={data} isMobile={isMobile} />;
  } else if (role === "teknisi") {
    content = <TeknisiDashboard user={user} data={data} isMobile={isMobile} />;
  } else if (role === "procurement") {
    content = (
      <ProcurementDashboard
        user={user}
        data={data}
        now={now}
        isMobile={isMobile}
      />
    );
  } else if (role === "finance") {
    content = (
      <FinanceDashboard
        user={user}
        data={data}
        approvals={approvals}
        isMobile={isMobile}
      />
    );
  } else if (role === "hr") {
    content = (
      <HrDashboard
        user={user}
        data={data}
        isMobile={isMobile}
      />
    );
  } else if (role === "gudang") {
    content = <GudangDashboard user={user} data={data} isMobile={isMobile} />;
  } else if (role === "se") {
    content = <SeDashboard user={user} data={data} isMobile={isMobile} />;
  } else if (role === "kandang") {
    content = <KandangDashboard user={user} isMobile={isMobile} />;
  } else {
    content = (
      <CustomRoleDashboard
        user={user}
        data={data}
        approvals={approvals}
        isMobile={isMobile}
      />
    );
  }

  return <>{content}</>;
}
