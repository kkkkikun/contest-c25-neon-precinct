# Security Policy

## Threat Model

Neon Precinct is a **100% client-side, offline-capable static web application**:
- **Zero network requests**: No backend, no external AI APIs, no telemetry, no third-party scripts, fonts, or media.
- **Zero credentials**: No API keys, OAuth tokens, or user accounts are handled or stored.
- **XSS prevention**: All HUD and UI strings are rendered via `textContent` and explicit DOM nodes. `.innerHTML`, `eval()`, and `new Function()` are banned in `src/` and enforced in CI by `tools/lint.mjs`.
- **Safe deserialization**: `RouteLearner.fromJSON()` validates schema version, grid/graph geometry, array shapes, and numeric bounds before allocating state.

## Supported Versions

| Version | Supported |
|---|---|
| 1.1.x | Yes |
| 1.0.x | Security fixes via upgrade to 1.1.x |

## Reporting a Vulnerability

If you discover a security issue (for example, an XSS vector in URL parameter handling or a malformed-state crash in `RouteLearner.fromJSON()`), please open a private security advisory on the GitHub repository or contact the repository maintainer directly. Include a minimal reproduction case and the affected file/line.
