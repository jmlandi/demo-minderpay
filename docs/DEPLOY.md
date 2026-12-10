# Publishing the demo on the web

**In short:** one small Google Cloud virtual machine (a rented computer that runs 24 hours) runs the demo, Caddy gives it a free HTTPS certificate, and Google sign-in keeps strangers out.

> What is this file for? It is the step-by-step guide for the repo owner. Each step is a copy-and-paste command or a click in the Google Cloud console.
> Scripts: `deploy/setup.sh` (first time) and `deploy/update.sh` (later updates). Settings template: `deploy/minderpay.env.example`.

## What you get

```
 people's browser
       │  https://demo-pay.minders.io  (port 443)
       ▼
 ┌──────────────── Google Cloud VM "minderpay-demo" ────────────────┐
 │  Caddy (web server, HTTPS certificate on its own)                 │
 │       │  forwards to 127.0.0.1:3000 only                          │
 │       ▼                                                           │
 │  MinderPay (Node 22, run by systemd, restarts if it crashes)     │
 │       │                                                           │
 │  /var/lib/minderpay/workspaces  (persistent disk, 30 GB)         │
 └───────────────────────────────────────────────────────────────────┘
```

## (a) Create the VM

1. Open the Google Cloud console, **Compute Engine → VM instances → Create instance**.
2. **Name:** `minderpay-demo`. **Region:** `us-central1`. **Machine type:** `e2-micro` (2 vCPU shared, 1 GB of memory).
3. **Boot disk:** click **Change**. Pick **Debian GNU/Linux 12 (bookworm) or 13 (trixie)**. Set the type to **Standard persistent disk** and the size to **30 GB**.
   - Do **not** pick "Balanced persistent disk". It is not in the free allowance.
4. Under **Firewall**, tick **Allow HTTP traffic** and **Allow HTTPS traffic**.
5. Give the VM a **reserved static external IP**: **VPC network → IP addresses → Reserve external static address**, then attach it to the VM. This keeps the address the same after a restart.
6. Click **Create**.

> **Warning, possible cost:** Google may charge for the external IPv4 address. Third-party reports say about USD 3.65 per month. Check the **Billing** page after the first day. Free credits cover it, but confirm it yourself.

## (b) Point the domain at the VM

In the DNS panel of `minders.io` (wherever the domain is managed), add:

| Type | Name | Value | TTL |
|---|---|---|---|
| A | `demo-pay` | the static IP from step (a) | 300 |

Wait a few minutes. Caddy needs this record to exist before it can get the certificate.

## (c) Create the Google sign-in client

Create or pick a Google Cloud project that belongs to the minders.io organization (Google Workspace). "Internal" is only offered for projects inside the organization. Put the VM in the same project (step (a)).

1. Google Cloud console, **APIs & Services → OAuth consent screen**. Choose user type **Internal** (only people in your Google Workspace can sign in) and fill in the app name and your email.
2. **APIs & Services → Credentials → Create credentials → OAuth client ID**.
3. **Application type:** **Web application**.
4. **Authorised redirect URI:** `https://demo-pay.minders.io/auth/callback` (exactly this).
5. Copy the **Client ID** and the **Client secret**. You will paste them in step (d). Do not put them in chat, git or email.

Also have an **OpenAI API key** ready: on the web the agents answer with OpenAI (`AGENT_MODE=llm`, model `gpt-5.4-nano`), which is a paid service. Each user gets at most `AGENT_DAILY_LIMIT` (30) questions a day. Do not put the key in chat, git or email.

## (d) Install on the VM

1. Google Cloud console → **Compute Engine → VM instances** → click **SSH** next to `minderpay-demo`. A terminal opens in the browser.
2. Copy the code and run the first setup (the domain is the only argument):

   ```bash
   sudo git clone https://github.com/jmlandi/demo-minderpay /opt/minderpay
   sudo bash /opt/minderpay/deploy/setup.sh demo-pay.minders.io
   ```

   The first run installs Node 22, Caddy and the rest, then stops and asks for the Google values. It is safe to run it again.

3. Fill in the Google values (paste the Client ID and the Secret from step (c)) and the OpenAI key:

   ```bash
   sudo nano /etc/minderpay/minderpay.env
   ```

   Set `GOOGLE_CLIENT_ID=`, `GOOGLE_CLIENT_SECRET=` and `OPENAI_API_KEY=` on their lines. Save with Ctrl+O, Enter, then Ctrl+X.
   No OpenAI key? Change `AGENT_MODE=llm` to `AGENT_MODE=mock`: the built-in demo agent answers and nothing is billed.

4. Run the setup again. It now starts the app and checks it:

   ```bash
   sudo bash /opt/minderpay/deploy/setup.sh demo-pay.minders.io
   ```

   The last line says `Pronto. Abra: https://demo-pay.minders.io`.

### Already installed before the AI agent?

The settings file is created only once, so an update does not change it. To switch the AI agent on, edit it (`sudo nano /etc/minderpay/minderpay.env`), set these lines (add the ones that are missing), then restart with `sudo systemctl restart minderpay`:

```
AGENT_MODE=llm
OPENAI_API_KEY=        <- paste your key here
OPENAI_MODEL=gpt-5.4-nano
AGENT_DAILY_LIMIT=30
```

## (e) Check it works

1. Open `https://demo-pay.minders.io` in a browser.
2. Click the sign-in button and sign in with a `@minders.io` Google account.
3. You land on the admin panel (`/admin`). From there, **Open demo** opens the app. A Google account from another domain is refused.
4. To invite an analyst, send them the address. Any `@minders.io` Google account can sign in.

## (f) Everyday commands

| What you want | Command (in the VM's SSH terminal) |
|---|---|
| Update to the newest version (goes back to the last working version by itself if the new one fails) | `sudo bash /opt/minderpay/deploy/update.sh` |
| See if the app is running | `systemctl status minderpay` |
| Read the latest log lines | `sudo journalctl -u minderpay -n 100` |
| Restart the app | `sudo systemctl restart minderpay` |

> **How updates work.** Each version is built into its own folder, `/opt/minderpay-app/releases/<version>`. The app runs from `/opt/minderpay-app/current`, which points to the live one. `update.sh` keeps the 3 newest versions. If the new version does not answer its health check within 20 seconds, `update.sh` switches back to the previous version, restarts it, and reports the failure (exit code 1). The code clone in `/opt/minderpay` is only the source; the app does not run from it.

> **Never paste `/etc/minderpay/minderpay.env` anywhere** (chat, email, screenshots, git). It holds the Google secret, the workspace secret and the OpenAI key.

## (g) What a restart does

- **Signed-in people are signed out.** Sessions live in memory.
- **Pasted keys are gone.** Keys live in memory only, on purpose.
- **Workspaces stay.** The demo data is kept on the disk.
- **Idle workspaces are deleted** by the cleaner (the sweeper) after a period without use.

## (h) Cost and backups

| Item | Cost | Notes |
|---|---|---|
| VM `e2-micro`, us-central1 | free allowance | Check the Billing page for your account |
| Standard persistent disk, 30 GB | free allowance | Balanced disk is **not** free |
| External static IPv4 | possibly billed | About USD 3.65 per month per third-party reports; check Billing |
| HTTPS certificate (Caddy) | free | Let's Encrypt, automatic |

**Not backed up, on purpose.** The demo data is temporary: a clean restart of the demo is the reset. There is one VM and no redundancy. If the VM is deleted, the workspaces are gone.
