import Image from "next/image";
import type { ReactNode } from "react";
import type { AppRole } from "@/app/lib/auth/roles";
import {
  HORORA_ACCESSIBLE_PRODUCT_NAME,
  HORORA_ASSET_CANVAS_PX,
  HORORA_LIGHT_ASSET_PATH,
} from "@/app/lib/brand/horora-premium-2027";
import { cn } from "./cn";
import UserIdentityBadge from "./UserIdentityBadge";

type PageHeaderProps = {
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  navigation?: ReactNode;
  actions?: ReactNode;
  userIdentity?: string | null;
  userRoleLabel?: string | null;
  userRole?: AppRole | null;
  logoSrc?: string;
  logoAlt?: string;
  className?: string;
  compact?: boolean;
};

export default function PageHeader({
  eyebrow,
  title,
  subtitle,
  navigation,
  actions,
  userIdentity,
  userRoleLabel,
  userRole,
  logoSrc = HORORA_LIGHT_ASSET_PATH,
  logoAlt = HORORA_ACCESSIBLE_PRODUCT_NAME,
  className,
  compact = false,
}: PageHeaderProps) {
  const isPremiumHeader = className?.includes("ui-page-header-premium-2027");
  const showEyebrow = Boolean(eyebrow);
  const showSubtitle = Boolean(subtitle);
  const hasCopy = Boolean(showEyebrow || title || showSubtitle || navigation);

  return (
    <section
      className={cn("ui-page-header", compact && "ui-page-header-compact", className)}
    >
      <div className="ui-page-header-logo">
        <div className="ui-page-header-logo-shell">
          <Image
            src={logoSrc}
            alt={logoAlt}
            width={HORORA_ASSET_CANVAS_PX}
            height={HORORA_ASSET_CANVAS_PX}
            priority
            style={{
              width: "100%",
              height: "100%",
              objectFit: "contain",
              display: "block",
            }}
          />
        </div>
      </div>

      {hasCopy ? (
        <div className="ui-page-header-copy">
          {showEyebrow ? (
            <p
              className={cn(
                "ui-page-header-eyebrow",
                isPremiumHeader && "ui-page-header-eyebrow-premium-2027"
              )}
            >
              {eyebrow}
            </p>
          ) : null}
          {title ? (
            <h1
              className={cn(
                "ui-page-header-title",
                isPremiumHeader && "ui-page-header-title-premium-2027"
              )}
            >
              {title}
            </h1>
          ) : null}
          {showSubtitle ? <p className="ui-page-header-subtitle">{subtitle}</p> : null}
          {navigation ? (
            <div className="ui-page-header-navigation">{navigation}</div>
          ) : null}
        </div>
      ) : null}

      {actions || userIdentity ? (
        <div className="ui-page-header-actions">
          {userIdentity ? (
            <UserIdentityBadge value={userIdentity} roleLabel={userRoleLabel} role={userRole} />
          ) : null}
          {actions}
        </div>
      ) : null}
    </section>
  );
}
