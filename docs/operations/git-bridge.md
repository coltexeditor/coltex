# Git bridge

[All docs](../README.md) · [Server operations](./operations.md)

Copy the clone URL from project settings
(`<your ColTex address>/api/git/<project id>.git`). Use any username and a
personal token from **Settings → Sync services** as the password. Select Git
access and limit it to the projects you need. An MCP-only token cannot
authenticate Git. Use an OS credential manager and avoid putting tokens in URLs.

- Clone and pull require project access. A read-only token is sufficient.
- Push requires a writable token and an owner or editor role. Both the token
  scope and your current project membership must allow the operation.
- Only fast-forward pushes to `main` are accepted. Pull and reconcile changes
  made in the browser before pushing again.
- For an authentication failure, check the token's purpose, expiry and scope.
  Revoke lost tokens in **Sync services**. Replace expired or revoked tokens
  and remove stale credentials from your credential manager.

Behind a reverse proxy, make sure large request bodies are allowed for
`/api/git/` (pushes of images and PDFs).
