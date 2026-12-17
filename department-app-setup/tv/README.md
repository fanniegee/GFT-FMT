# GFT.TV web service

This directory is the standalone GFT.TV web-service source. In Render, set the service root directory to `department-app-setup/tv`; use `npm start` as the start command. The static viewer pages and channel pages are served here. Viewer API requests are securely proxied to the GFT-FMT API on the same site origin.

Set `GFT_FMT_API_ORIGIN` to the deployed GFT-FMT server origin if it differs from `https://gft-fmt.onrender.com`. Set `GFT_TV_PUBLIC_ORIGIN` in the GFT-FMT server to the deployed public GFT.TV origin so account verification emails link to this service.

The viewer registration and monthly plan request flow is ready, but plan charges and paid access activation stay disabled until a real payment provider, merchant account and verified payment callback are connected on GFT-FMT.
