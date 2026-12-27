# UniMart contracts

This directory holds the **source of truth** for cross-language contracts. REST and async event shapes are defined here first; TypeScript and Go types are generated from these files.

## Sources

| File                                   | Purpose                                                                 |
| -------------------------------------- | ----------------------------------------------------------------------- |
| `openapi.yaml`                         | Public REST API contract (OpenAPI 3.0.3, generated with `oapi-codegen`) |
| `events/image-optimize.v1.schema.json` | Redis Stream job contract (JSON Schema 2020-12)                         |

## Generated artifacts

| Artifact                                  | Generated from                                         |
| ----------------------------------------- | ------------------------------------------------------ |
| `packages/shared/src/generated/api.ts`    | `openapi.yaml` via `openapi-typescript`                |
| `packages/shared/src/generated/events.ts` | event JSON Schema via `scripts/generate-contracts.mjs` |
| `api/internal/contract/openapi_gen.go`    | `openapi.yaml` via `oapi-codegen`                      |
| `worker/internal/contract/events_gen.go`  | event JSON Schema via `scripts/generate-contracts.mjs` |

Generated files are committed. Do not edit them directly.

Request DTOs exported by `@unimart/shared` (`LoginRequest`, `CreateProductRequest`, `CreateOrderRequest`, …) are type aliases onto `components['schemas']` from the generated file, so the frontend compiles against the contract instead of a hand-maintained copy. Order detail responses include optional contact and remark snapshots. Order reports, exact order-chat session lookup, and bounded `limit`/`offset`/`beforeId` parameters are also part of the REST contract.

## Commands

```bash
npm run generate:contracts  # regenerate TS + Go artifacts
npm run check:contracts     # regenerate and fail if committed artifacts are stale
npm run test:contract       # validate examples against OpenAPI/JSON Schema and check generated types
```

## Runtime validation

Zod schemas in `packages/shared/src/schemas.ts` remain the runtime validators for incoming HTTP requests. `contracts/__tests__/contract.test.mjs` verifies that representative payloads satisfy both the Zod schemas and the OpenAPI component schemas, so the two cannot silently drift.

The contract rejects manual product status values outside `ON_SALE` and `SOLD`. `RESERVED` and `DELETED` are controlled by order and deletion workflows. `POST /api/orders/{id}/chat` resolves the session from the order participants, while `GET /api/chat/sessions/{sessionId}` reads one authorized session without selecting another conversation as a fallback. `POST /api/orders/{id}/reports` persists a trimmed 1–1000 character report, and administrators page through reports with `GET /api/admin/order-reports`.

The backend publishes Redis Stream events with `version: 1`. The Go worker sends unknown versions and malformed payloads to `unimart:image:optimize:dead`. It acknowledges a rejected message only after the dead-letter write succeeds. If the write fails, the message remains pending for `XAUTOCLAIM` recovery.
