# @nekte/bridge

> MCP-to-NEKTE proxy — get 90%+ token savings with zero backend changes.

Translates MCP (Model Context Protocol) servers into NEKTE capabilities, adding progressive discovery, version hashing, compression, caching, and metrics.

## Install

```bash
npm install @nekte/bridge
```

## Usage

```bash
# Start the bridge with a config file
nekte-bridge --config bridge.example.json
```

See [bridge.example.json](bridge.example.json) for configuration format.

## Dependencies

- [@nekte/core](https://github.com/nekte-protocol/protocol) — Protocol types and schemas
- [@nekte/server](https://github.com/nekte-protocol/nekte-ts) — Server transport layer

## License

MIT
