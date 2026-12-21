# UniMart contracts

This directory holds the **source of truth** for cross-language contracts. REST and async event shapes are defined here first; TypeScript and Go types are generated from these files.

## Sources

| File | Purpose |
| --- | --- |
| `openapi.yaml` | Public REST API contract (OpenAPI 3.0.3, generated with `oapi-codegen`) |
| `events/image-optimize.v1.schema.json` | Redis Stream job contract (JSON Schema 2020-12) |

## Generated artifacts

| Artifact | Generated from |
| --- | --- |
| `packages/shared/src/generated/api.ts` | `openapi.yaml` via `openapi-typescript` |
| `packages/shared/src/generated/events.ts` | event JSON Schema via `scripts/generate-contracts.mjs` |
| `api/internal/contract/openapi_gen.go` | `openapi.yaml` via `oapi-codegen` |
| `worker/internal/contract/events_gen.go` | event JSON Schema via `scripts/generate-contracts.mjs` |

Generated files are committed. Do not edit them directly.

Request DTOs exported by `@unimart/shared` (`LoginRequest`, `CreateProductRequest`, `CreateOrderRequest`, …) are type aliases onto `components['schemas']` from the generated file, so the frontend compiles against the contract instead of a hand-maintained copy.

## Commands

```bash
npm run generate:contracts  # regenerate TS + Go artifacts
npm run check:contracts     # regenerate and fail if committed artifacts are stale
npm run test:contract       # validate examples against OpenAPI/JSON Schema and check generated types
```

## Runtime validation

Zod schemas in `packages/shared/src/schemas.ts` remain the runtime validators for incoming HTTP requests. `contracts/__tests__/contract.test.mjs` verifies that representative payloads satisfy both the Zod schemas and the OpenAPI component schemas, so the two cannot silently drift.

Redis Stream events are versioned. Backend publishes `version: 1`; the Go worker rejects unknown versions and malformed payloads into `unimart:image:optimize:dead`.
