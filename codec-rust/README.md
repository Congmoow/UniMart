# UniMart codec sidecar (Rust)

Rust CLI that transcodes optimized JPEG/PNG uploads into AVIF (`ravif`) and WebP (`webp`).

The Go image worker invokes it after its own resize/re-encode pass when `CODEC_SIDECAR_BIN` is set (Compose sets `/app/unimart-codec`). Derivatives are written next to the original as `<stem>.avif` and `<stem>.webp`; failures are logged and never fail the image job.

```bash
cargo test
cargo run -- input.jpg /tmp/out 82
```
