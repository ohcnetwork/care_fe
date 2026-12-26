import careConfig from "@careConfig";
import { useEffect } from "react";

import { scrubSentryEvent } from "@/Integrations/sentryScrub";

interface Props {
  disabled?: boolean;
}

export default function Sentry({ disabled }: Props) {
  useEffect(() => {
    if (disabled) return;
    if (!careConfig.sentry.dsn || !careConfig.sentry.environment) {
      return;
    }

    import("@sentry/browser").then((Sentry) => {
      Sentry.init({
        ...careConfig.sentry,
        dataCollection: {
          userInfo: false,
          cookies: false,
          httpHeaders: false,
          httpBodies: [],
          urlQueryParams: false,
        },
        beforeSend: (event) => scrubSentryEvent(event),
      });
    });
  }, [disabled]);

  return null;
}
