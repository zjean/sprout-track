# Single sign-on (OIDC)

Caretakers can sign in through an OpenID Connect identity provider (Authelia, Authentik,
Keycloak, Pocket ID, ...) instead of typing their login ID and PIN. It is off unless
`OIDC_ISSUER` is set; with it unset nothing changes.

- An SSO login signs you in as a **caretaker of the family whose login page you are on**.
- An admin links a caretaker to an identity by filling in **SSO username** in the
  caretaker form (only shown when OIDC is configured). Nobody is created automatically;
  an identity with no linked caretaker in that family cannot sign in.
- The PIN login stays. The family login page shows a **Sign in with SSO** button under
  the PIN pad.
- The system caretaker (login ID `00`) can never be linked.
- Inside the native app the web button is hidden: the app has its own **Sign in with SSO** on its
  "Connect to a family" screen (fork of mobile-app-v1). It runs the flow in the system browser
  (Safari / Custom Tab, so passkeys work) and comes back on `sprouttrack://sso`. See
  "Native app" below. The IdP needs no extra redirect URI: the callback is still the server's.

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `OIDC_ISSUER` | yes | Issuer URL, e.g. `https://auth.example.com`. Discovery is read from `{issuer}/.well-known/openid-configuration`. Unset = feature off. |
| `OIDC_CLIENT_ID` | yes | Client ID registered at the IdP. |
| `OIDC_CLIENT_SECRET` | yes | Client secret (plain text; the IdP stores its hash). |
| `APP_URL` | yes | Public base URL of Sprout Track, e.g. `https://baby.example.com`. The redirect URI is `{APP_URL}/api/auth/oidc/callback`; it is never taken from the request's Host header. |
| `OIDC_CLAIM` | no | Claim matched against the caretaker's SSO username. Default `preferred_username` (the Authelia username). Use `email` to match on email; an email the IdP marks `email_verified: false` is refused. Matching ignores case and surrounding spaces. |
| `OIDC_BUTTON_LABEL` | no | Button text, e.g. `Sign in with Authelia`. Default: the translated "Sign in with SSO". |

If `OIDC_ISSUER` is set but any required value is missing or invalid, SSO stays off and the
server logs an error. With Docker, add the variables to the `environment:` list of the
`app` service.

## Authelia

Generate a client secret and its hash:

```sh
docker run --rm authelia/authelia:latest authelia crypto hash generate pbkdf2 --variant sha512 --random --random.length 72 --random.charset rfc3986
```

Put the **random password** in `OIDC_CLIENT_SECRET` and the **digest** in Authelia's
`client_secret`:

```yaml
identity_providers:
  oidc:
    clients:
      - client_id: 'sprout-track'
        client_name: 'Sprout Track'
        client_secret: '$pbkdf2-sha512$310000$...'   # the digest, never the plain secret
        public: false
        authorization_policy: 'two_factor'
        redirect_uris:
          - 'https://baby.example.com/api/auth/oidc/callback'
        scopes: ['openid', 'profile', 'email']
        response_types: ['code']
        grant_types: ['authorization_code']
        require_pkce: true
        pkce_challenge_method: 'S256'
        token_endpoint_auth_method: 'client_secret_basic'
        userinfo_signed_response_alg: 'none'
```

```sh
OIDC_ISSUER=https://auth.example.com
OIDC_CLIENT_ID=sprout-track
OIDC_CLIENT_SECRET=<the random password>
APP_URL=https://baby.example.com
OIDC_BUTTON_LABEL=Sign in with Authelia
```

Authelia (4.39+) keeps `preferred_username` and `email` out of the ID token unless a claims
policy asks for them; Sprout Track then reads the claim from the userinfo endpoint, so no
claims policy is needed.

Then, per caretaker: edit the caretaker and set **SSO username** to their Authelia username.

## How it works

1. `GET /api/auth/oidc/start?family=<slug>` checks the IP lockout and the family, creates
   `state`, `nonce` and a PKCE (S256) verifier, stores them in a signed, httpOnly,
   `SameSite=Lax` cookie (`oidc_flow`, path `/api/auth/oidc`, 10 minutes, `Secure` when
   `APP_URL` is https or `COOKIE_SECURE=true`) and redirects to the IdP.
2. `GET /api/auth/oidc/callback` checks `state`, exchanges the code (with the verifier,
   `client_secret_basic`), and verifies the ID token with `jose`: signature against the
   IdP's JWKS (asymmetric algorithms only, `alg: none` refused), `iss`, `aud`, `exp`,
   `nonce`. It then sets a signed, httpOnly, single-use `oidc_handoff` cookie (60 s)
   holding the verified identity and family, and redirects to `/{slug}#sso=ok`.
3. The login page sees `#sso=ok`, clears the fragment and `POST`s
   `/api/auth/oidc/exchange`. That route burns the handoff (a replay fails), looks up an
   active, non-deleted, non-system caretaker of that active family linked to the
   identity, and returns exactly the session the PIN login returns (same JWT claims and
   refresh cookie, built by `app/api/utils/caretaker-session.ts`).

The session JWT is never in a URL: the browser receives it only in the body of the
same-origin `POST`. The fragment only carries `ok`, `error` or `locked`.

Every failure (bad state, token checks, no linked caretaker, replayed handoff) counts
toward the shared IP lockout (3 failures = 5 minutes) and shows one generic message on
the login page, so the page does not say whether an identity is linked.

## Native app

1. The shell makes its own PKCE pair and opens
   `/api/auth/oidc/start?family=<slug>&app=<S256 challenge>` in the system browser.
2. The callback verifies the IdP as above, then, instead of the handoff cookie, redirects
   to `sprouttrack://sso?code=<signed, 60 s>` (failures: `?error=error|locked`). The code
   carries the identity, family, a `jti` and the app's challenge.
3. The shell closes the browser and `POST`s `/api/auth/oidc/exchange` with
   `{ "code", "verifier" }`. The server checks `S256(verifier)` against the challenge in the
   code and burns the `jti` like the cookie handoff, so a code another app intercepts on the
   custom scheme is useless without the verifier. The session then goes into the WebView like
   a PIN login, and the shell registers native push with it.

The access token lifetime (`AUTH_LIFE`) decides how often the app goes back to the IdP: when
the WebView's session ends, the shell runs SSO again (no prompt while the IdP session lasts).


## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| No SSO button on the login page or in the app | `OIDC_ISSUER` unset, or a required value missing (the server logs which). The app also hides it for a family without caretakers. |
| "Single sign-on failed" | Usually no active caretaker in this family has that **SSO username**, or the claim differs (`OIDC_CLAIM`, default `preferred_username`). That case is not logged, on purpose; IdP-side failures (state, token, claim missing) are. |
| Server log: `fetch failed` / certificate error on discovery | The server can't reach or doesn't trust the IdP. With a private CA, give Node the CA: `NODE_EXTRA_CA_CERTS=/path/ca.pem`. |
| IdP: "redirect_uri does not match" | The IdP's redirect URI must be exactly `{APP_URL}/api/auth/oidc/callback`, and `APP_URL` must be the address users open. |
| "Too many failed attempts" | Three SSO or PIN failures from one IP lock it for 5 minutes. |
| App asks for SSO often | The app re-runs SSO when the web session ends: raise `AUTH_LIFE`, or the IdP's session / remember-me lifetime. |
