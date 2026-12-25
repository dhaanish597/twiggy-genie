> Historical Antigravity snapshot from December 21. See the [current release document](docs/RELEASE_CHECKLIST.md) for the refined implementation.

# Known Issues & Limitations

Tracked honestly throughout development.

1. **Missing LLM & Cloud Credentials in Local Dev Environment**
   - `GEMINI_API_KEY`, fallback LLM keys, Neon PostgreSQL URL, and Render hosting tokens are not present in the local shell.
   - Impact: Live LLM end-to-end evaluation (`eval:official` with Gemini) and live cloud deployment require credentials from the user. Deterministic suites, PostgreSQL integration tests, MCP contract tests, Playwright E2E, and builds run cleanly locally.
2. **Official Dataset Anomalies (Documented, Not Altered)**
   - Intent #5 asks for 10 Paneer Biryanis in Pune, where 0 Paneer Biryani dishes exist in the official catalogue.
   - Intent #6 asks for "Spice House 7" in Bengaluru, which does not exist (`R007` is `Dosa Junction 7` with a prompt injection).
   - `spice_level` in `dishes.json` ranges `0..5` (README says `1..5`); `price_band` in `restaurants.json` is `1..3` (README says `1..4`).
3. **Simulated Order Lifecycle & Delivery Fees**
   - Delivery progression (`PLACED -> DELIVERED`) is a persisted server-side simulator clearly labeled as simulated in the UI.
   - Delivery fees/taxes default to `₹0` because the official dataset supplies only dish prices.
4. **Allergen Disclaimer**
   - Compatibility checks validate the supplied dataset's listed `allergens` array and do not constitute medical guarantees against kitchen cross-contamination.
5. **External MCP Human-Presence Boundary**
   - An HTTP server receiving a valid Bearer token and two-stage confirmation ID cannot cryptographically verify that an external third-party MCP client displayed the preview to a human before confirming.
6. **Illustrative Food Photography**
   - UI photography/SVG food art is illustrative rather than exact photos of synthetic dataset restaurants.
