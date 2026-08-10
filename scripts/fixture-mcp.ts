/**
 * Local fixture MCP server for Voyager demos.
 * Endpoint: http://127.0.0.1:3921/mcp
 * Demo token: voyager-demo-token
 * Also serves a tiny landing page at http://127.0.0.1:3921/
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'

const PORT = 3921
const TOKEN = 'voyager-demo-token'

function unauthorized(res: ServerResponse): void {
  res.writeHead(401, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ error: 'unauthorized', hint: `Use Bearer ${TOKEN}` }))
}

function checkAuth(req: IncomingMessage): boolean {
  const header = req.headers.authorization ?? ''
  return header === `Bearer ${TOKEN}` || header === TOKEN
}

function createMcp(): McpServer {
  const server = new McpServer(
    { name: 'voyager-fixture', version: '0.1.0' },
    {
      instructions:
        'Voyager fixture MCP. Tools: echo, add, site_summary. Auth with Bearer voyager-demo-token.'
    }
  )

  server.tool('echo', 'Echo a message back', { message: z.string() }, async ({ message }) => ({
    content: [{ type: 'text', text: `echo: ${message}` }]
  }))

  server.tool(
    'add',
    'Add two numbers',
    { a: z.number(), b: z.number() },
    async ({ a, b }) => ({
      content: [{ type: 'text', text: String(a + b) }]
    })
  )

  server.tool(
    'site_summary',
    'Return a canned summary for the fixture site',
    { topic: z.string().optional() },
    async ({ topic }) => ({
      content: [
        {
          type: 'text',
          text: `Fixture site summary${topic ? ` about ${topic}` : ''}: this is a local Voyager demo page with an MCP server on /mcp.`
        }
      ]
    })
  )

  server.resource('welcome', 'fixture://welcome', async (uri) => ({
    contents: [
      {
        uri: uri.href,
        mimeType: 'text/plain',
        text: 'Welcome to the Voyager fixture MCP resource.'
      }
    ]
  }))

  server.prompt('greet', 'A greeting prompt', { name: z.string() }, async ({ name }) => ({
    messages: [
      {
        role: 'user',
        content: { type: 'text', text: `Say hello to ${name} from Voyager.` }
      }
    ]
  }))

  return server
}

const LANDING = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Voyager Fixture Site</title>
  <style>
    body { font-family: Georgia, serif; margin: 0; background: #f4f7f5; color: #142019; }
    main { max-width: 720px; margin: 0 auto; padding: 64px 24px; }
    h1 { font-size: 2.6rem; margin: 0 0 12px; }
    p { line-height: 1.55; font-size: 1.1rem; }
    code { background: #e2ebe6; padding: 2px 6px; border-radius: 4px; }
    button { margin-top: 18px; padding: 10px 16px; border: 0; background: #0f3d2e; color: #fff; border-radius: 8px; cursor: pointer; }
  </style>
</head>
<body>
  <main>
    <h1>Voyager Fixture</h1>
    <p>This local site has an MCP server at <code>/mcp</code>.</p>
    <p>When Voyager discovers it, connect with token <code>voyager-demo-token</code>.</p>
    <button id="cta">Click me (tracked)</button>
    <form style="margin-top:16px" onsubmit="alert('submitted'); return false;">
      <input name="q" placeholder="Try submitting…" />
      <button type="submit">Submit</button>
    </form>
  </main>
  <script>
    document.getElementById('cta').onclick = () => alert('clicked');
  </script>
</body>
</html>`

async function handleMcp(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!checkAuth(req)) {
    unauthorized(res)
    return
  }

  const server = createMcp()
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined
  })
  await server.connect(transport)

  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const raw = Buffer.concat(chunks).toString('utf8')
  const body = raw ? JSON.parse(raw) : undefined

  await transport.handleRequest(req, res, body)
}

const httpServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`)

  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(LANDING)
    return
  }

  if (url.pathname === '/.well-known/mcp/server-card.json') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({
        name: 'Voyager Fixture MCP',
        description: 'Local demo MCP for Voyager',
        endpoint: `http://127.0.0.1:${PORT}/mcp`
      })
    )
    return
  }

  if (url.pathname === '/mcp') {
    void handleMcp(req, res).catch((err) => {
      console.error(err)
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: String(err) }))
      }
    })
    return
  }

  res.writeHead(404)
  res.end('Not found')
})

httpServer.listen(PORT, '127.0.0.1', () => {
  console.log(`[fixture-mcp] http://127.0.0.1:${PORT}/`)
  console.log(`[fixture-mcp] MCP endpoint http://127.0.0.1:${PORT}/mcp`)
  console.log(`[fixture-mcp] token: ${TOKEN}`)
})
