import { Folders } from "lucide-react";
import { useTranslation } from "react-i18next";
import YakOutline from "/logos/SQ-YakShaver-LogoIcon-Outline.svg?url";
import logoImage from "/logos/YakShaver-Horizontal-Color-Darkmode.svg?url";
import { IdentityServerAuthManager } from "../auth/IdentityServerAuthManager";
import { ScreenRecorder } from "../recording/ScreenRecorder";
import { SettingsDialog } from "../settings/SettingsDialog";
import { SidebarLink } from "../ui/sidebar-link";
import { StatusDashboard } from "./StatusDashboard";
import { StatusDashboardErrorBoundary } from "./StatusDashboardErrorBoundary";

export default function Sidebar() {
  const { t } = useTranslation("home");
  return (
    <div className=" fixed top-0 left-0 w-[18rem] h-full bg-black/60 border-r border-white/25 flex flex-col gap-6 p-8 z-40">
      <h1>
        <img src={logoImage} alt="YakShaver" />
      </h1>
      <ScreenRecorder showButtonOnly={true} className="w-full justify-start" />
      <nav className="flex flex-col gap-6">
        <SidebarLink to="/">
          <img src={YakOutline} alt="YakShaver" className="h-5 w-5" />
          {t("nav.shaves")}
        </SidebarLink>
        <SidebarLink to="/projects">
          <Folders className="h-5 w-5" />
          {t("nav.projects")}
        </SidebarLink>
      </nav>
      <StatusDashboardErrorBoundary>
        <StatusDashboard />
      </StatusDashboardErrorBoundary>
      <div className="relative bottom-0 mt-auto flex flex-col gap-3 left-0">
        <SettingsDialog />
        <IdentityServerAuthManager />
      </div>
    </div>
  );
}
