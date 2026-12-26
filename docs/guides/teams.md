# Set up a team

[All docs](../README.md) · [Writing and review](./writing.md)

A lab can invite researchers once, share a paper with the lab group and grant a reviewer access to just that paper. Start in **Settings** from the avatar menu.

## Invite people to the server

The first account is the system administrator. In **Manage users → Invitations**, create a single-use link, set an expiry and optionally limit the link to one email address. Copy the link for an address the recipient can reach. Revoke unused links from the same page.

The system administrator manages the whole instance and can appoint admins to manage their own teams. Team admins can invite members and manage their own invitees. People who already have accounts can go straight to the group invitation.

## Share a project with a group

1. Anyone with an account can open **Settings → Groups**, create a group and invite existing accounts by name or email.
2. Invitees accept under **Groups → Invitations**. A pending invitation gives no group access.
3. In the project, the owner opens **Share**, selects a group they belong to, chooses a role and clicks **+**. The owner can also invite a single account directly.

| Project role | What the member can do |
| --- | --- |
| Viewer | Read, comment, compile and download |
| Reviewer | Also propose text changes as tracked suggestions |
| Editor | Edit files directly, manage files and accept or reject suggestions |
| Owner | Manage members, transfer ownership and delete the project |

New members inherit the group role when they join. Leaving removes access granted through that group. An individual grant can give a member a different role and remains independent of group membership. To remove someone's access, check both the group and the individual entry in **Share**.

Administrators can publish a project they own as a template and share it with their groups. A lab can keep one thesis template and let members start independent projects from it.

## Give the team access to AI

AI groups control models and usage limits separately from project sharing.

1. The system administrator connects a provider in **Settings → AI management → AI services**. Options include API keys, supported subscription logins and self-hosted endpoints such as Ollama, vLLM and LM Studio.
2. Under **AI usage & access**, create an AI group, choose models and assign members. Track usage per person and set daily, weekly or monthly limits. Only the system administrator can use the built-in AI agent without an AI group.
3. For automatic model choice, configure Judge, Light and Strong and set the reasoning level for each. Judge routes requests to Light or Strong. The [Pi guide](../operations/pi-runtime.md) covers runtime selection.

Project permissions still apply. A viewer or reviewer with AI access can ask questions, but the built-in AI agent cannot change that project for them.

## Manage the instance

- **Account** has two-step verification and personal sign-in activity. The system administrator can review instance-wide sign-ins and end sessions in **Sign-ins**.
- **Overview** shows aggregate CPU and memory use for the ColTex server, compiler, PostgreSQL and Valkey.
- **Network** manages Tailscale and Cloudflare Tunnel. **Storage & backups** schedules WebDAV backups with optional encryption. See [project storage](../operations/storage.md) and [backups](../operations/backups.md) for local or S3-compatible storage and restores.
