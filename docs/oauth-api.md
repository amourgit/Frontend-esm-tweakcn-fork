# OAuth 2.0 API

EGEN Theme Studio exposes an OAuth 2.0 API so external apps can authenticate users and access their data.

## Registering an app

Register an OAuth app via the CLI script:

```bash
npx tsx scripts/create-oauth-app.ts \
  --name "My App" \
  --redirect-uris "https://myapp.com/callback" \
  --scopes "themes:read,profile:read" \
  --description "Optional description"
```

This outputs a `client_id` and `client_secret`. The secret is shown once and cannot be retrieved later.

## Authorization flow

Standard OAuth 2.0 Authorization Code flow. PKCE is supported but optional.

### 1. Redirect the user to authorize

```
GET https://<URL_DU_SERVICE>/api/oauth/authorize
  ?client_id=CLIENT_ID
  &redirect_uri=https://myapp.com/callback
  &response_type=code
  &scope=themes:read profile:read
  &state=RANDOM_STRING
```

If the user is not signed in, they'll be shown a sign-in page. After signing in, they're redirected to your `redirect_uri` with an authorization code:

```
https://myapp.com/callback?code=AUTH_CODE&state=RANDOM_STRING
```

### 2. Exchange the code for tokens

```bash
curl -X POST https://<URL_DU_SERVICE>/api/oauth/token \
  -d grant_type=authorization_code \
  -d client_id=CLIENT_ID \
  -d client_secret=CLIENT_SECRET \
  -d code=AUTH_CODE \
  -d redirect_uri=https://myapp.com/callback
```

Response:

```json
{
  "access_token": "...",
  "refresh_token": "...",
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "themes:read profile:read"
}
```

### 3. Call the API

Pass the access token as a Bearer token:

```bash
curl https://<URL_DU_SERVICE>/api/v1/themes \
  -H "Authorization: Bearer ACCESS_TOKEN"
```

### 4. Refresh tokens

Access tokens expire after 1 hour. Use the refresh token to get a new pair:

```bash
curl -X POST https://<URL_DU_SERVICE>/api/oauth/token \
  -d grant_type=refresh_token \
  -d client_id=CLIENT_ID \
  -d client_secret=CLIENT_SECRET \
  -d refresh_token=REFRESH_TOKEN
```

### 5. Revoke tokens

```bash
curl -X POST https://<URL_DU_SERVICE>/api/oauth/revoke \
  -d token=ACCESS_OR_REFRESH_TOKEN
```

## Using with Better Auth's genericOAuth

EGEN Theme Studio works as a provider with Better Auth's `genericOAuth` plugin:

```typescript
// server
import { genericOAuth } from "better-auth/plugins";

export const auth = betterAuth({
  plugins: [
    genericOAuth({
      config: [
        {
          providerId: "egen-theme-studio",
          clientId: process.env.THEME_STUDIO_CLIENT_ID,
          clientSecret: process.env.THEME_STUDIO_CLIENT_SECRET,
          authorizationUrl: "https://<URL_DU_SERVICE>/api/oauth/authorize",
          tokenUrl: "https://<URL_DU_SERVICE>/api/oauth/token",
          userInfoUrl: "https://<URL_DU_SERVICE>/api/oauth/userinfo",
          scopes: ["themes:read", "profile:read"],
        },
      ],
    }),
  ],
});
```

```typescript
// client
import { genericOAuthClient } from "better-auth/client/plugins";

const authClient = createAuthClient({
  plugins: [genericOAuthClient()],
});

await authClient.signIn.oauth2({
  providerId: "egen-theme-studio",
  callbackURL: "/dashboard",
});
```

## API endpoints

All endpoints require `Authorization: Bearer <access_token>`.

### `GET /api/oauth/userinfo`

OIDC-compatible userinfo endpoint. Returns flat user fields. Requires `profile:read` scope.

```json
{
  "sub": "user_123",
  "name": "Jane Doe",
  "email": "jane@example.com",
  "picture": "https://..."
}
```

### `GET /api/v1/me`

Returns the authenticated user's profile. Requires `profile:read` scope.

```json
{
  "data": {
    "id": "...",
    "name": "Jane Doe",
    "email": "jane@example.com",
    "image": "https://..."
  }
}
```

### `GET /api/v1/themes`

Returns themes, most recently modified first. Requires `themes:read` scope.

| Query parameter | Description |
|---|---|
| `scope` | `mine` (default — the authenticated user's themes), `system` (the built-in themes), `users` (every user's themes — needs `themes:read:all`) or `all` (everything the token may read: yours + system, or everything with `themes:read:all`). Anything else returns `400`. |
| `include_deleted` | `1` also returns deleted themes (their `deletedAt` is set; deleting bumps `updatedAt`, so `updated_since` reports it). Lets an external system propagate deletions. |
| `updated_since` | ISO 8601 date. Only themes created or modified **strictly after** this date are returned. Use the largest `updatedAt` you already hold to fetch only new versions. An invalid date returns `400`. |

The response carries an `ETag`. Send it back in `If-None-Match`: if nothing changed, the API answers `304 Not Modified` with no body.

```json
{
  "data": [
    {
      "id": "...",
      "name": "My Theme",
      "styles": { ... },
      "createdAt": "2025-01-01T00:00:00.000Z",
      "updatedAt": "2025-01-01T00:00:00.000Z"
    }
  ]
}
```

### `GET /api/v1/themes/:themeId`

Returns a single theme by ID. Returns your own themes and the system themes (any theme with `themes:read:all`). Requires `themes:read` scope. Supports `ETag` / `If-None-Match` like the list endpoint (`updatedAt` acts as the version marker).

## Scopes

| Scope | Description |
|-------|-------------|
| `themes:read` | Read the user's saved themes |
| `profile:read` | Read the user's profile (name, email, avatar) |
| `themes:read:all` | **Service applications only.** Read the themes of **every** user and the system themes (includes `themes:read`). Never grantable through the user authorization screen (`invalid_scope`). |

## Service applications (server-to-server)

For a backend that must read every user's themes (e.g. TokiForge) without any user present:

```bash
npx tsx scripts/create-oauth-app.ts --name "TokiForge" --service   # no redirect URIs, default scope themes:read:all
```

```bash
curl -X POST https://studio.example.org/api/oauth/token \
  -F grant_type=client_credentials -F client_id=<id> -F client_secret=<secret>
# → { "access_token": "...", "token_type": "Bearer", "expires_in": 3600, "scope": "themes:read:all" }
```

- The token is bound to **no user** and has **no refresh token**: request a new one when it expires (1 h) or is rejected.
- A service application can **only** use `client_credentials`: the authorization-code and refresh-token grants answer `unauthorized_client`, and `/api/oauth/authorize` refuses it. `client_credentials` from a non-service application answers `unauthorized_client`.
- With `themes:read:all`, `GET /api/v1/themes` accepts `scope=users` (all users' themes), `system`, or `all` (everything); `scope=mine` is meaningless without a user and answers `400`. A user token asking for `scope=users` gets `403`.
- Every theme carries `author` (`{ id, name }`, `null` for system themes).
- `/api/v1/me` and `/api/oauth/userinfo` answer for users only.

## PKCE support

For public clients (e.g. SPAs, mobile apps), use PKCE by adding `code_challenge` and `code_challenge_method=S256` to the authorize request, then `code_verifier` when exchanging the code.

## Error responses

All error responses follow the OAuth 2.0 spec:

```json
{
  "error": "invalid_token",
  "error_description": "Invalid or expired access token"
}
```

### Theme fields

Every theme (list, detail) carries `author` (`{ id, name }`, `null` for system themes), `id`, `name`, `description`, `source` (`USER` | `BUILT_IN`), `isDefault`, `version` (latest numbered version or `null`), `revision` (current state), `metadata`, `styles`, `createdAt`, `updatedAt`, `deletedAt`.

### `GET /api/v1/themes/{id}/versions`

The numbered versions of a theme, **oldest first**, each with `version`, `revision` (the state it tags), `notes`, `createdAt`, `createdBy` (`{ id, name }` or `null`), `name`, `description`, `metadata` and the full `styles` of the tagged state. Readable for your own themes and for system themes; `404` otherwise (the existence of other users' themes is never revealed).

### `GET /api/v1/themes/{id}/revisions`

The full state history, oldest first: `revision`, `parentRevision`, `message`, `origin` (`SEED` | `CREATE` | `DERIVE` | `SAVE` | `RESTORE`), `contentHash`, `createdAt`, `createdBy`, `version` (when tagged), `name`, `description`, `metadata`. Add `?include=styles` for the content of every state (large — request it only to archive).
