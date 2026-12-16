'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/src/components/ui/button';
import { useLocalization } from '@/src/context/localization';
import { useOidcConfig } from '@/src/hooks/useOidcConfig';
import { isNativeApp } from '@/src/utils/native-app';
import { readSsoResult } from '@/src/utils/oidc-handoff';
import { storeCaretakerSession } from './storeCaretakerSession';

interface SsoLoginProps {
  familySlug: string;
  lockoutTime: number | null;
  onLockoutChange: (time: number | null) => void;
  onUnlock: (caretakerId?: string) => void;
}

// "Sign in with SSO" next to the PIN pad. Renders nothing unless OIDC is configured,
// and never inside the native shell (the web login must not be a path there).
export default function SsoLogin({ familySlug, lockoutTime, onLockoutChange, onUnlock }: SsoLoginProps) {
  const { t } = useLocalization();
  const { enabled, label } = useOidcConfig();
  const [inShell, setInShell] = useState(true);
  const [error, setError] = useState('');
  const handled = useRef(false);

  // Back from the IdP: the outcome is in the fragment, the session in an httpOnly cookie.
  useEffect(() => {
    setInShell(isNativeApp());
    if (handled.current) return;
    handled.current = true;
    const result = readSsoResult(window.location.hash);
    if (!result) return;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);

    const fail = (locked: boolean) => {
      if (locked) onLockoutChange(Date.now() + 5 * 60 * 1000);
      setError(locked ? t('Too many failed attempts. Please try again later.') : t('Single sign-on failed. Use your PIN or ask an admin to link your account.'));
    };
    if (result !== 'ok') return fail(result === 'locked');

    fetch('/api/auth/oidc/exchange', { method: 'POST' })
      .then(async (res) => {
        const body = await res.json();
        if (!body.success) return fail(res.status === 429);
        await storeCaretakerSession(body.data);
        onUnlock(body.data.id);
      })
      .catch(() => fail(false));
  }, [onLockoutChange, onUnlock, t]);

  if (inShell) return null;
  return (
    <div className="w-full max-w-[240px] mx-auto space-y-2">
      {enabled && (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={!!lockoutTime}
          onClick={() => window.location.assign(`/api/auth/oidc/start?family=${encodeURIComponent(familySlug)}`)}
        >
          {label || t('Sign in with SSO')}
        </Button>
      )}
      {error && <p role="alert" className="text-red-500 text-sm login-error text-center">{error}</p>}
    </div>
  );
}
