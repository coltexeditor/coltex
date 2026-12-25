# Settings

Click your avatar at the bottom left and choose **Settings**. With the sidebar open, press `/` to filter the pages you can access. Search for a page or a setting such as “password” or “language”. Press `↓` to focus the first result and `Enter` to open it.

- **Account**: your display name (shown to collaborators, in comments and in the history), the colour of your avatar (also your cursor in the editor; **Automatic** is the one ColTex picked), and your password. Changing the password can sign out your other devices. Passwords need 8 or more characters with an uppercase letter, a lowercase letter and a number; symbols are optional. The rating shown while typing (weak, fair, good, strong) rises with length and symbols. Sign-up and admin resets follow the same rules. Your sign-in email can only be changed by an administrator. Two-step verification and your sign-in activity are on this page too (below). Click your avatar in **Account** to upload, replace or remove a photo.
- **Appearance** — Choose from six themes and 14 languages. Before sign-in, the browser sets the default language and light or dark mode. After sign-in, your saved language and theme follow your account. PDF pages stay white.
- **Sync services**: connect your Zotero account (see [References](#/help/references)), and create and revoke git tokens (see [Files](#/help/files)): each one for Git, MCP or both, read and write or read only, for all your projects or some, with an expiry. Use one token per computer, so you can revoke it on its own.
- **Groups**: the groups you are in, invitations to answer, and new groups; see below.
- **Agent**: your AI usage over the last 7, 30 or 90 days (requests, tokens, cost, per day and per model) and what is left of your limit (when you have the AI agent), what AI agents may change for you (**Permissions**), and connecting your own AI agents over **MCP**, with their tokens; see [AI agent](#/help/ai).
- **AI skills** (when you have the AI agent): your own skills, the built-in ones, and a chat with the AI agent for writing skills; see [AI agent](#/help/ai).

## Groups

**Settings → Groups** lists the groups you are in. A project can be shared with a whole group (see [Collaboration](#/help/collaboration)), and administrators share templates with groups (see [Templates](#/help/templates)).

- Anyone can make a group: **Create group** and give it a name. You are its owner.
- Owners invite anyone with an account on this server through **Invite someone by name or email**. The person gets a notification and joins with **Join** under **Invitations** on this page, or turns it down with **Decline**. Until then they are listed as **Invited**, and the owner can **Withdraw invitation**.
- In a member's ⋯ menu, owners **Make owner** (or **Make member**) and **Remove** them. The group's ⋯ menu has **Rename** and **Delete group** for owners, and **Leave group**.
- A group always has an owner: the last owner makes someone else owner before leaving, or deletes the group.
- Leaving a group, being removed from it, or its deletion takes away the projects shared with it, except those you were added to on your own.

## Two-step verification

With two-step verification on, signing in asks for a code from an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, 1Password, Bitwarden…) after the password. It is your own choice; nobody else can turn it on for you.

1. In **Settings → Account**, under **Two-step verification**, click **Turn on** and enter your password.
2. Scan the QR code with the app (or type the setup key into it), then enter the 6-digit code it shows.
3. Save the 10 **recovery codes** (copy them, or download them as a file). Each one signs you in once instead of a code, if you lose your phone. They are shown only now.

At sign-in, after the password, enter the code from the app, or click **Use a recovery code**. **Don’t ask again on this device for 30 days** skips the code in that browser. **New recovery codes** replaces the old ones (keep the new ones); **Turn off** goes back to the password alone. Git and MCP tokens work as before.

> Lost both the phone and the recovery codes? The system administrator can turn two-step verification off for your account on the server (`coltex reset-2fa <email>`); you then sign in with your password and can turn it on again.

## Sign-in activity

**Sign-in activity** at the bottom of **Settings → Account** lists the sign-ins to your account, newest first: when, the result (signed in, wrong password, wrong code, refused), the browser and system, and the address with where it is: the local network, Tailscale, or for an address on the internet its country, region, city and network operator. Places come from a database on the server; addresses are never sent elsewhere to look them up. Records are kept 90 days.

Editor settings (font size, colours, Vim…) are under **Settings** at the bottom of the editor's left rail; see [Editor](#/help/editor).
