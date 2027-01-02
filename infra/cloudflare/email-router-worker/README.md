# Geopodatki.si Cloudflare Email Router Worker

Routes inbound emails sent to `podpora@geopodatki.si`, `info@geopodatki.si`, and `racuni@geopodatki.si` to:

1. **Admin Cockpit Webhook** (`ADMIN_INGEST_URL`, default `https://admin.geopodatki.si/api/v1/ingest/inbound-email`) authenticated with `Authorization: Bearer <INBOUND_EMAIL_WEBHOOK_SECRET>`.
2. **Backup Forwarding** (`BACKUP_FORWARD_TO`), always executed even if the webhook fails or times out.

Attachments are forwarded as metadata only (`filename`, `contentType`, `size`) without binary blobs.

## Setup

```bash
cd infra/cloudflare/email-router-worker
npm install
npx wrangler secret put INBOUND_EMAIL_WEBHOOK_SECRET
npx wrangler secret put BACKUP_FORWARD_TO
npx wrangler deploy
```

Then in **Cloudflare Dashboard → Email → Email Routing → Routing Rules**, route:

- `podpora@geopodatki.si` → Worker: `geopodatki-email-router`
- `info@geopodatki.si` → Worker: `geopodatki-email-router`
- `racuni@geopodatki.si` → Worker: `geopodatki-email-router`
