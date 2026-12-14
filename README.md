# GenAI Inventory Assistant

A Next.js App Router project for inventory monitoring, demand planning, reorder recommendations, and voice-assisted inventory questions. It starts with 200 fictional grocery products across 12 categories. The original Basmati Rice demo is included.

## Start the project

On Windows, double-click **START NEXT APP.cmd** and keep the terminal open. The first run installs the locked dependencies and needs internet access. Open the local address printed by Next.js, usually http://127.0.0.1:3000.

From a terminal in this project folder:

```sh
npm ci
npm run dev
```

Node.js 22.13 or newer is required for the team SQLite workspace. For a production check, run `npm run build` and `npm run start`.

## Try the ESE demo

1. Open **Reorder alerts** and click **Basmati Rice**. Its 20 units cover about four days. Estimated demand over the seven-day supplier lead time is 35 units.
2. Go to **Ask assistant**. Select English (India) or Hindi. Use **Record voice**, allow the microphone, speak, and press **Stop**. A player appears under the controls. Use **Dictate** to put speech into the question directly when your browser offers dictation.
3. Review or edit the question and press **Send**.
4. Open **Data**, download the sample CSV, and upload a modified copy. Change Rice stock to 70 to see its alert clear.

Recording works on localhost or HTTPS in browsers with MediaRecorder and microphone access. Browser dictation support depends on the browser, microphone permissions, and its recognition service. Recordings are available for playback while the chat stays open.

## Replenishment workspace

- Open **Reorder alerts → Review purchase drafts**, or choose **Replenishment**.
- The sample includes illustrative supplier quotes in INR and a sample donor branch. For your CSV, enter supplier name, unit price, current quantity available, delivery days, shipping and GST in **Edit supplier quotes**.
- Early warnings appear in the workspace. You can enable desktop notifications while the app is open. Ask the assistant “What if demand increases by 30% for Basmati Rice?” to preview a change without applying it.
- The app generates an estimated bill automatically for eligible items. It compares supplier timing, availability and estimated cost. The estimate applies GST to the item subtotal. Review the amounts and use **Confirm purchase order** once.
- Under **Compare suppliers**, assign weights to unit price, lead time and on-time delivery percentage. Edit a quote to add reliability from your delivery records, or leave it empty. The demo percentages are fictional. The weighted recommendation complements the draft's stockout, availability and full-cost checks.
- Confirmed orders are recorded locally. **Print / save PDF** exports a purchase order and estimate you can share. The app does not email suppliers, take payment or generate a supplier-issued tax invoice.
- **Mark received** increases on-hand stock. **Record sale** reduces it, rejects overselling and records stockout days. **Transfer stock** moves inventory from the donor branch and preserves its reserve.
- Import dated demand history with the header sku,date,units_sold,stockout. Use past dates in YYYY-MM-DD format and 0 or 1 for stockout. Each SKU/date pair is unique. A date from the uploaded history overrides any local entries for that date.
- The forecast averages in-stock days in a 56-day window, with the original seven-day CSV values as a fallback. The sample supplies a 28-day demo history. Festival and promotion changes are adjustable assumptions, and missed demand is an estimate.
- Scenario settings, supplier quotes, orders and movements persist in IndexedDB on the same browser and website. Importing a different inventory snapshot starts a separate ledger. To return to a previous ledger, reopen the same inventory snapshot.

## Enable live AI and recorded-audio transcription

1. Copy `.env.example` to `.env.local`.
2. Set `GROQ_API_KEY` to your Groq key and restart Next.js.
3. In the chat, select **Record & transcribe**. After **Stop**, the recording is sent to the Groq transcription service and the returned text is added to the question. Review it and press **Send** to ask the inventory assistant.

The live chat sends your question and calculated inventory metrics to Groq. The API key stays on the server. The app does not persist uploaded recordings. Without the key, typed questions and browser-dictated questions use the rule-based demo assistant. Audio playback is available independently of live AI.

## CSV and calculation

Use one row per SKU. Required columns are `sku`, `product`, `category`, `stock`, `lead_days`, `safety_stock`, and `sold_d1` through `sold_d7`. Enter the seven sales days oldest first and use zero when there were no sales. A CSV can contain up to 250 products and occupy up to 192 KB. Invalid imports leave the current dataset active.

Daily demand is the last seven days of sales divided by seven. The app uses that rate to estimate next-week demand and supplier lead-time demand. It rounds lead-time demand up and adds safety stock to calculate the reorder point. Suggested orders bring flagged items up to the reorder point plus one further week of demand. The simple forecast assumes a steady sales rate and excludes promotions, seasonality, and incoming purchase orders.

## Planning team workspace

Run **START PLANNING TEAM.cmd** for an interactive localhost demo. In **Planning team**, choose a demo Planner, Admin or Viewer and sign in. The launcher enables three deliberately public demo logins for local evaluation.

- Open **System architecture** in the sidebar to inspect the stages and jump into the working flow. The application uses Next.js server routes, SQLite for the localhost demo or Postgres when hosted, and a JavaScript histogram gradient-boosted model.
- The ERP importer accepts SKU or item_code, date or sales_date, and units_sold or quantity. A stockout column is optional. It validates records, merges duplicate product dates and reports skipped rows.
- With 60 training and holdout rows after lag preparation, the gradient-boosted model uses recent lags and calendar inputs. Short histories use a recent-average fallback. Fourteen- and thirty-day bands are approximate holdout-error estimates.
- Use a negative or positive demand change and a supplier delay to recalculate the order recommendation. The assistant reads the team stock snapshot, forecasts, policies and supplier comparisons. It uses GPT-OSS 120B with a server key, seven read-only tools and up to four tool rounds. A traced rule-based fallback is available.
- Planners can submit purchase drafts, while Admins approve, reject and mark receipts. Viewers can review forecasts and orders. Use the decision brief and approved purchase order downloads for confirmed INR estimates and IST timestamps. Supplier emails are previews. Server-side PO decisions and inventory changes are logged.
- Team data are stored transactionally in SQLite on the local Next.js server, separately from the browser-only inventory ledger. Older workspace JSON is imported when the database is first opened. Use **Sync current inventory and quotes** to send that ledger’s latest snapshot to the team. Keep team storage on a persistent volume and use one server process.
- For a non-demo local setup, leave TEAM_DEMO unset and set TEAM_LOCAL_ENABLED=1, TEAM_SESSION_SECRET and separate TEAM_ADMIN_PASSWORD, TEAM_PLANNER_PASSWORD and TEAM_VIEWER_PASSWORD values. Use strong credentials. GROQ_API_KEY remains optional for the local demo. Team mode is disabled by default outside the dedicated launcher.

### Enable Planning Team on Vercel

1. In the Vercel project, open **Storage** and connect a hosted Postgres integration such as Neon. Connect it to the Production environment. The app reads `TEAM_DATABASE_URL`, `POSTGRES_URL`, or `DATABASE_URL`, in that order. If setting the URL yourself, use the provider's pooled connection string with its TLS settings.
2. In **Settings → Environment Variables**, set `TEAM_ENABLED=1` for Production. Add `TEAM_SESSION_SECRET` (at least 32 characters) and three distinct passwords of 16–160 characters as secrets: `TEAM_ADMIN_PASSWORD`, `TEAM_PLANNER_PASSWORD`, and `TEAM_VIEWER_PASSWORD`. Generate independent random values and share each role password only with its users. To generate a secret locally, run `node -p "require('node:crypto').randomBytes(32).toString('hex')"`.
3. Deploy the updated project and open **Planning team**. The first successful login creates and seeds the Postgres workspace. In a fresh database, it starts with the sample catalog and its own orders and audit history. To use your inventory, sign in as Planner or Admin and use **Sync current inventory and quotes**.

On your own browser, select **Remember this role on this browser for 7 days** when signing in. After sign-out, select the same role to sign in without entering its password again. Each role must be verified separately. Select **Forget saved roles on this browser** on the sign-in screen to remove the saved sign-ins.

The hosted **Public demo** opens Admin, Planner and Viewer with one click. Demo stock, drafts and audit records are shared by demo visitors and stored separately from the private team. The demo uses sample data and the rule-based assistant. Set `TEAM_PUBLIC_DEMO=0` to hide the public demo and invalidate its sessions.

Postgres stores the shared workspace in a single JSONB row. Each write locks that row within a transaction, so draft, approval and receipt changes remain consistent across Vercel instances. The Windows launcher continues to use its own SQLite data. Local demo credentials apply only to the localhost setup.

## Supplier comparison API and demo

Send a JSON `POST` to `/api/supplier-comparison`. For example:

```json
{
  "suppliers": [
    {"id":"local","name":"Demo Local","unitPrice":68,"leadDays":7,"reliability":92},
    {"id":"express","name":"Demo Express","unitPrice":77,"leadDays":3,"reliability":98}
  ],
  "ids": ["local","express"],
  "weights": {"unitPrice":40,"leadDays":35,"reliability":25}
}
```

The response includes `status: "success"`, `recommendedId: "express"`, and scores of 60 for Express and 40 for Local. Omit `ids` to compare every submitted quote. Weights range from 0 to 100, and at least one must be positive. Scores are relative to the selected suppliers. Lower price and lead time and higher reliability score better. Equal scores are reported as a tie.

- If any selected supplier lacks a weighted metric, that metric is omitted for the entire comparison and the remaining weights are normalized again. The UI renders a fallback notice and shows the missing value as **Unavailable**. With no shared metrics it shows no ranking. Partial records can use a null or omitted field.
- Invalid or duplicate IDs and invalid weights return HTTP 400. Unknown selected IDs return HTTP 404. The UI displays the API error. The endpoint compares the supplied browser quotes without a model or database call.
- Run `node --test tests/*.test.mjs` and `npm run build`. The ranking is in `lib/supplier-comparison.mjs`, the API is in `app/api/supplier-comparison/route.js`, and the comparison UI is in `components/SupplierComparison.jsx`.

### Agentic supplier demo

In **Replenishment → Compare suppliers → Ask the supplier agent**, ask **“Which supplier can deliver before we run out? Give speed more weight.”** Then try **“Compare suppliers based only on price.”**

- `POST /api/supplier-agent` accepts the same quote and weight fields as the comparison endpoint, plus `question` and `stockCoverDays`.
- With `GROQ_API_KEY`, the model chooses from three read-only tools: list quotes, compare with weights or supplier IDs, and check delivery against actual stock cover. The server validates model arguments, executes the tool against the current quotes, and provides its results to the model for the next step. The UI shows actual tool inputs and outputs under **Agent tool calls**.
- JavaScript calculates the scores and timing. The model interprets the request, chooses tools and arguments, and explains the results. The same sample data can yield different recommendations when the priorities change.
- Without a working model connection, the UI labels the result **Rule-based fallback**. Tests use mock model responses and include an invalid ID followed by another tool call.

## Project structure

- `app/` contains the dashboard page, layout, styles, and Next.js API routes.
- `components/` contains the React workspace and microphone controls.
- `lib/` contains the shared inventory planning logic and server request helpers.
- `public/` contains the sample CSV and locally bundled Lucide icons.
- `LUCIDE-LICENSE.txt` contains the upstream icon attribution.

Commit the contents of this folder, including `package-lock.json` and `.env.example`. Local credentials, dependencies, and build output are ignored.
