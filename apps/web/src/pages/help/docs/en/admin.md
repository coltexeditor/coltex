# Administration

The system administrator sees the Administration pages under **Settings** in the avatar menu; admins see **Manage users** and **Invitations** there, for their own team.

## Users and invitations

- There is no public sign-up: accounts come only from invitation links, and projects are shared only with people who have an account.
- Accounts have one of three roles:
  - **Member**.
  - **Admin**: leads a **team**, say a supervisor and their students. The members an admin invites join the admin's team, and the admin manages only them.
  - **System admin**: there is exactly one, the account made at first-run setup. It runs the whole instance (AI services, backups, network) and sees everyone. Nobody can be made a second one, so one admin account can't take the instance over.
- **Invitations**: single-use links, for one email or (with the email left empty) for anyone with the link, with an expiry. A pending invitation's links stay in the list (**Link**), one for every address ColTex can be reached at (LAN, Tailscale, Cloudflare). The system admin invites members or admins and chooses the new account's **AI group**. Admins invite members only, into their own team; those members get the admin's AI group. Admins see and revoke only their own invitations.
- **Manage users**: the system admin sees every account, makes people members or admins, moves members between teams (**Team** in the row's menu), resets passwords, opens **Sign-ins and devices**, and suspends or deletes accounts. The list marks accounts that are **Locked** and those with **Two-step** verification on. An admin sees themselves and their team, and resets passwords, suspends or deletes only their team's members. Deleting an account deletes the projects it owns.
- To hand the system admin role to someone else (or get it back when that account is lost), run `coltex cli system-admin <email>` on the server; the previous system admin becomes an admin.
- Forgot a password, the system admin's included? Run `coltex cli reset-password <email>` on the server: it asks for the new password twice and signs that account out everywhere. The account's owner gets a notification that it happened, and the server's log (`coltex logs`) records it.
- Lost the phone for two-step verification and the recovery codes? `coltex reset-2fa <email>` turns it off for that account (with a notification to its owner and a line in the server's log).

## Sign-ins

Only the system admin sees **Sign-ins**: every sign-in to the instance (also attempts with emails that have no account), with the result, browser and system, and the address with where it is. Click a person (or use **Sign-ins and devices** in Manage users) to see their sign-ins and the devices they are signed in on; **Sign out** ends one device's session, **Sign out everywhere** all of them. Everyone else sees only their own, in **Settings → Account**.

ColTex protects sign-in by itself, without outside services. An address counts as familiar for an account when the account signed in from it in the last 90 days.

- From unfamiliar addresses, failures count for the account, whatever the address: from the third attempt on, the browser first works out a small puzzle (proof of work, about a second, automatic); after 5 failures, 15 minutes' wait; after 10 the account is **locked** for unfamiliar addresses. The system admin gets a notification and unlocks it here or in Manage users (**Unlock**).
- From familiar addresses, every 5 failures mean 15 minutes' wait, and they are never locked: the owner can still sign in from where they usually work while their account is locked.
- An address on the internet that fails 20 times within an hour, with any accounts, is blocked for a day; blocked addresses are listed at the top of **Sign-ins** with **Unblock**. Addresses on the local network or the tailnet are never blocked: several people may share one.

Locked out yourself? Run `coltex unlock <email>` (or `coltex unlock <address>` for a blocked address) on the server.

## AI services

Opening **Pi runtime** reads only the server’s local state. Select **Check for updates** to refresh the signed list without installing anything. On restart, the server verifies the saved list again. Administrators can switch the whole instance to any listed version. ColTex downloads missing packages only after confirmation.

Use **Manage versions** to search by version number and review model changes. Confirm the switch to follow the download in the same dialog. You can close it and reopen it with **View progress**.

Only Pi 1.2.0 ships in the image. Pi 1.11.0 and 1.12.0 are available on demand once published in the signed index. Active requests finish on the old version. ColTex upgrades preserve the selected Pi version. Only its package is cached. You can return to the bundled version offline. Other versions require a download. Automatic updates check every 12 hours when enabled. Choosing an older or bundled version turns them off. New upstream releases appear after testing and signing. Switching Pi versions keeps your saved Agent chats. If a model is no longer available, choose another one to continue the conversation.

- **AI services**: connect providers with API keys or subscription sign-in (Claude Pro/Max, ChatGPT, Copilot…), or your own OpenAI-compatible servers (Ollama, vLLM, LM Studio…). Keys are stored encrypted, members never see them, and requests go through this server.
  - **Model list reachable** only confirms that the list responded. **API key verified** confirms authentication. Neither check generates text or runs a search. **Check unavailable** means ColTex cannot verify the connection this way.
  - **Self-hosted endpoints** — Choose a preset or **Custom**. Enter the endpoint name, base URL, protocol and model IDs. Add a key if required. Model ids as the server names them, comma-separated. Changing the URL clears the saved key.
  - **Thinking configuration** — Set **Thinking effort** for each model. Default leaves thinking to the server. **Custom** JSON — Sent with every model request. Do not include keys or secrets.
- If a subscription sign-in ends on a localhost address that doesn't load, copy that full address from the address bar back into ColTex.
- Set the three models of **Auto** and everyone starts on automatic choice: the **judge** (a cheap, fast model) reads each message and hands it to the **light** model (quick questions, small fixes) or the **strong** one (several errors, changes across files, careful writing). Until all three are set, people start on the first model they may use. Each Auto role has its own model and thinking level. Select a model first to see the levels it supports.
- **Web search**: Anthropic, OpenAI and ChatGPT models search with their own built-in search, with nothing to set up. For other models, **Connect** a search service (DeepSeek, Tavily, Exa or Brave Search) and paste its API key; DeepSeek can also use the key of a connected DeepSeek provider. Some accounts must first allow the built-in search at the provider: if requests then fail, turn it off in that provider's menu, and its models use the search service. Web search is off by default. Turn it on for the current chat in the Agent model menu.
- **Several search services**: connect as many as you like; the one in use is marked **In use**, and **Use for search** in another one's menu switches to it. Removing the one in use switches to the next one connected.
- **AI usage & access**: requests and tokens for the group and per person. Who may use which models is set with **AI groups**: each group allows providers (including models added later) or single models, e.g. "PhD students" with the strong model and "Undergraduates" with the light one. Everyone is in at most one group, chosen in the invitation or later by opening the person in the list. Individual model access takes priority over group access and works without a group. Without either, only the system administrator has access.

  A group can also limit how much each of its members uses per day, week or month: tokens, cost (at list prices), or both. A message is refused once a member has reached the limit, until the next period starts (calendar days, weeks from Monday, months, in the server's time zone); the message that crosses it still finishes. The system admin has no limits.

  To adjust one person, open them in the list: under **Customise**, **Own model access** and **Own usage limit** replace their group's while switched on (own access works without a group too). The list marks them **Customised**.

## Storage and backups

- Project files are kept on the local disk or in S3-compatible storage, set when the server starts (`STORAGE` and `S3_*`). History, build output and the compiler's working copies stay in the data directory.
- **WebDAV backups** go to a folder on Nextcloud, ownCloud, a NAS or any WebDAV server. Each backup is one file with the database, every project's files and their history. Schedule them daily or weekly and choose how many to keep. Use an app password where the server offers one.
> **Encryption** — Keep the AES-256 backup password separately. Without it the archive cannot be opened. Only encrypted backups include the generated instance secret. If you use `COLTEX_SECRET`, save and restore it separately even with encryption. With a different secret, reconnect AI services and use `coltex reset-2fa <email>` for each account locked out of two-step verification.
- Restoring is done on the server with the `restore` command while the server is stopped; see the operations guide.

## Monitoring

**Overview** — In Docker, CPU and memory cover the ColTex server, compiler, PostgreSQL and Valkey. The clock shows browser time and ticks every second. History is sampled every 10 seconds and kept for 30 days.

## Network

**Network** lists the addresses ColTex is reached at (invitations and Git addresses use them), turns on the built-in Tailscale and Cloudflare Tunnel, and shows how requests reach the server. See [Deployment and network](#/help/deployment).
