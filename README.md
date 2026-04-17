# Chowdeck Slack Bot

Answers support agent questions by searching Slack history + Notion docs using Claude.

## How it works

1. Agent types `@chowdeck-bot what is the refund policy?` in any channel
2. Bot searches recent Slack messages and Notion pages for relevant context
3. Claude synthesizes an answer and replies in the thread

---

## Setup

### 1. Clone & install
```bash
git clone https://github.com/YOUR_USERNAME/chowdeck-slack-bot
cd chowdeck-slack-bot
npm install
```

### 2. Create a Slack App
- Go to https://api.slack.com/apps → Create New App → From Scratch
- **OAuth & Permissions** → Add these Bot Token Scopes:
  - `app_mentions:read`
  - `channels:history`
  - `chat:write`
  - `groups:history` (for private channels)
- Install app to workspace → copy the **Bot User OAuth Token**

### 3. Get your Notion API key
- Go to https://notion.so/my-integrations → New Integration
- Copy the **Internal Integration Token**
- Share your Notion pages/databases with this integration (open the page → Share → invite your integration)

### 4. Add environment variables
```bash
cp .env.example .env
# Fill in your keys
```

### 5. Deploy to Railway
- Push code to GitHub
- Go to https://railway.app → New Project → Deploy from GitHub
- Add environment variables in Railway dashboard (Settings → Variables)
- Copy your Railway URL (e.g. `https://chowdeck-bot.railway.app`)

### 6. Configure Slack Events
- Back in your Slack App → **Event Subscriptions** → Enable Events
- Request URL: `https://YOUR-RAILWAY-URL.railway.app/slack/events`
- Wait for ✅ Verified
- Subscribe to bot events: `app_mention`
- Save Changes → Reinstall App

### 7. Add bot to channels
In Slack: `/invite @chowdeck-bot` in any channel you want it active

---

## Usage

```
@chowdeck-bot what's the SLA for delivery complaints?
@chowdeck-bot how do we handle missing item refunds?
@chowdeck-bot what are the escalation steps for vendor issues?
```

The bot will reply in the thread with an answer sourced from Notion docs and recent Slack history.
