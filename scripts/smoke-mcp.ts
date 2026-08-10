import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

async function main(): Promise<void> {
  const client = new Client({ name: 'test', version: '0.0.1' })
  const transport = new StreamableHTTPClientTransport(new URL('http://127.0.0.1:3921/mcp'), {
    requestInit: { headers: { Authorization: 'Bearer voyager-demo-token' } }
  })
  await client.connect(transport)
  console.log('server', client.getServerVersion())
  console.log('instructions', client.getInstructions())
  const tools = await client.listTools()
  console.log(
    'tools',
    tools.tools.map((t) => t.name)
  )
  try {
    const resources = await client.listResources()
    console.log(
      'resources',
      resources.resources?.map((r) => r.name ?? r.uri)
    )
  } catch (e) {
    console.log('resources err', e instanceof Error ? e.message : e)
  }
  try {
    const prompts = await client.listPrompts()
    console.log(
      'prompts',
      prompts.prompts?.map((p) => p.name)
    )
  } catch (e) {
    console.log('prompts err', e instanceof Error ? e.message : e)
  }
  const result = await client.callTool({ name: 'add', arguments: { a: 21, b: 21 } })
  console.log('add', JSON.stringify(result))
  await client.close()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
