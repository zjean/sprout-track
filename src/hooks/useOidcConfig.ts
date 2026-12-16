import { useEffect, useState } from 'react';

export interface OidcClientConfig {
  enabled: boolean;
  label: string | null;
}

// Whether SSO (OIDC) login is configured on the server. Disabled until known.
export function useOidcConfig(active = true): OidcClientConfig {
  const [config, setConfig] = useState<OidcClientConfig>({ enabled: false, label: null });
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    fetch('/api/auth/oidc')
      .then((res) => res.json())
      .then((body) => { if (!cancelled && body.success) setConfig(body.data); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [active]);
  return config;
}
