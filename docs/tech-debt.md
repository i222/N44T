# Technical debt

- Windows bundle and manual UI smoke checks still require a Windows environment; the current verification covers macOS packaging and cross-platform Rust/TypeScript compilation.
- The existing frontend has 26 non-blocking Biome warnings, mostly hook dependency guidance and index keys. They predate this publication cleanup and were not mass-rewritten.
- `npm audit` reports three high-severity advisories in development dependencies; production dependencies report no advisories. Resolve the development tree separately rather than applying an unreviewed automatic upgrade.
