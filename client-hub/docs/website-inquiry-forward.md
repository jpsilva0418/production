# Send website inquiries into the Client Hub

**Not applied.** The website (`jp-web-design/`, branch `claude/jp-silva-digital-launch`)
deploys to jpsilvadigital.com, so this change waits for JP's OK.

## 1. One shared secret, on both Vercel projects
Generate a long random value (e.g. `openssl rand -hex 32`) and add it as a **Sensitive**
environment variable named `INTAKE_SECRET` on:
- the Client Hub project, and
- the `jp-silva-digital` project, plus `CLIENT_HUB_INTAKE_URL=https://<client-hub-domain>/api/inquiries`.

## 2. In `jp-web-design/api/inquiry.js`, after Resend accepts the email
```js
// Copy the lead into the Client Hub. Never blocks or fails the visitor's submission:
// the email to JP has already gone out.
async function forwardToHub(lead) {
  const url = process.env.CLIENT_HUB_INTAKE_URL;
  const secret = process.env.INTAKE_SECRET;
  if (!url || !secret) return;
  try {
    await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        source: lead.source,                 // 'contact' | 'planner'
        name: lead.name, email: lead.email, phone: lead.phone,
        business: lead.company, website_url: lead.website,
        services: lead.need, budget: lead.budget,
        message: [lead.message, lead.planSummary].filter(Boolean).join('\n\n'),
      }),
      signal: AbortSignal.timeout(4000),
    });
  } catch { /* the email already reached JP; the hub copy is best-effort */ }
}
```
Call `await forwardToHub(cleaned)` right after the successful Resend response, before
returning 2xx.
