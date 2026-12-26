# Dellivery NDR Rescue Pilot

A complete starter project for the 5-day forward-deployed engineering NDR rescue pilot.

## Quick Start

```bash
npm test          # Run policy, slot, STOP, and PII-redaction unit tests
npm run replay    # Replay sample NDR feed against mock TMS with retries & idempotency keys
npm start         # Launch live Ops Console at http://localhost:3000
```

## Included Guardrails
- **Deduplication**: `(ndr_id, attempt_no)` ingestion guard.
- **PII Vault**: Redacts phones/addresses before AI payload previews.
- **Policy Engine**: Blocks Sunday slots, enforces `today..+3d` window, requires house no + landmark + 6-digit pincode, blocks discount/refund promises, routes "never ordered" to RTO, and honors `STOP`.
- **Idempotent TMS Client**: Deterministic `Idempotency-Key` with retry backoff on simulated `500`s.
