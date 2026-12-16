// Persist a caretaker session returned by /api/auth (PIN) or /api/auth/oidc/exchange (SSO),
// plus the AUTH_LIFE / IDLE_TIME values used for client-side timeout checks.
export async function storeCaretakerSession(data: { id: string; token: string }): Promise<void> {
  localStorage.setItem('unlockTime', Date.now().toString());
  localStorage.setItem('caretakerId', data.id);
  localStorage.setItem('authToken', data.token);

  const authLifeData = await (await fetch('/api/settings/auth-life')).json();
  if (authLifeData.success) {
    localStorage.setItem('authLifeSeconds', authLifeData.data.toString());
  }

  const idleTimeData = await (await fetch('/api/settings/idle-time')).json();
  if (idleTimeData.success) {
    localStorage.setItem('idleTimeSeconds', idleTimeData.data.toString());
  }
}
