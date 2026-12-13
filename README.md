# GenAI Inventory Assistant

A Next.js App Router project for inventory monitoring, demand planning, reorder recommendations, and voice-assisted inventory questions. It starts with 14 fictional grocery products.

## Start the project

On Windows, double-click **START NEXT APP.cmd** and keep the terminal open. The first run installs the locked dependencies and needs internet access. Open the local address printed by Next.js, usually http://127.0.0.1:3000.

From a terminal in this project folder:

```sh
npm ci
npm run dev
```

Node.js 20.9 or newer is required. For a production check, run `npm run build` and `npm run start`.

## Try the ESE demo

1. Open **Reorder alerts** and click **Basmati Rice**. Its 20 units cover about four days. Estimated demand over the seven-day supplier lead time is 35 units.
2. Go to **Ask assistant**. Select English (India) or Hindi. Use **Record voice**, allow the microphone, speak, and press **Stop**. A player appears under the controls. Use **Dictate** to put speech into the question directly when your browser offers dictation.
3. Review or edit the question and press **Send**.
4. Open **Data**, download the sample CSV, and upload a modified copy. Change Rice stock to 70 to see its alert clear.

Recording works on localhost or HTTPS in browsers with MediaRecorder and microphone access. Browser dictation support depends on the browser, microphone permissions, and its recognition service. Recordings are available for playback while the chat stays open.

## Enable live AI and recorded-audio transcription

1. Copy `.env.example` to `.env.local`.
2. Set `GROQ_API_KEY` to your Groq key and restart Next.js.
3. In the chat, select **Record & transcribe**. After **Stop**, the recording is sent to the Groq transcription service and the returned text is added to the question. Review it and press **Send** to ask the inventory assistant.

The live chat sends your question and calculated inventory metrics to Groq. The API key stays on the server. The app does not persist uploaded recordings. Without the key, typed questions and browser-dictated questions use the rule-based demo assistant. Audio playback is available independently of live AI.

## CSV and calculation

Use one row per SKU. Required columns are `sku`, `product`, `category`, `stock`, `lead_days`, `safety_stock`, and `sold_d1` through `sold_d7`. Enter the seven sales days oldest first and use zero when there were no sales. A CSV can contain up to 150 products and occupy up to 192 KB. Invalid imports leave the current dataset active.

Daily demand is the last seven days of sales divided by seven. The app uses that rate to estimate next-week demand and supplier lead-time demand. It rounds lead-time demand up and adds safety stock to calculate the reorder point. Suggested orders bring flagged items up to the reorder point plus one further week of demand. The simple forecast assumes a steady sales rate and excludes promotions, seasonality, and incoming purchase orders.

## Project structure

- `app/` contains the dashboard page, layout, styles, and Next.js API routes.
- `components/` contains the React workspace and microphone controls.
- `lib/` contains the shared inventory planning logic and server request helpers.
- `public/` contains the sample CSV and locally bundled Lucide icons.
- `LUCIDE-LICENSE.txt` contains the upstream icon attribution.

Commit the contents of this folder, including `package-lock.json` and `.env.example`. Local credentials, dependencies, and build output are ignored.
