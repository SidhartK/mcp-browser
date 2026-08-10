# Voyager

MCP-aware Electron browser. Land on a site with a discoverable MCP server → connect with a token → chat with an OpenAI agent that can call that server’s tools. A private local relay stores composed functions and action history.

## Quick start

```bash
npm install

# terminal 1
npm run fixture-mcp

# terminal 2
npm run dev
```

1. Opens `http://127.0.0.1:3921/`
2. Connect with token `voyager-demo-token`
3. Settings → paste OpenAI API key
4. Ask the agent (e.g. `Add 21 and 21`)

## How it works

1. **Discover** — curated registry → `/.well-known` → official MCP registry  
2. **Connect** — Bearer token → MCP handshake → load tools/resources/prompts  
3. **Agent** — `gpt-5.6-luna` via OpenAI **Responses** API (`openai.responses(...)`) with MCP tools  

4. **Relay** — Hono on `127.0.0.1` for compose/actions + SQLite under Electron `userData`

## Scripts

- `npm run dev` — Electron + Vite  
- `npm run fixture-mcp` — local demo MCP on `:3921`  
- `npm run smoke-mcp` — handshake smoke test against the fixture  
