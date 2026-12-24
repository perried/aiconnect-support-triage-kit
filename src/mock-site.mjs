// A local stand-in for a site that embedded AI Connect, plus a stand-in for TensorPass's gateway.
// Everything runs on this computer. The gateway at https://plan.tensorpass.app is never contacted:
// the browser scenarios intercept those requests and answer them with a played model.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const ELEMENTS_BUNDLE = require.resolve('@tensorpass/aiconnect-elements/aiconnect-elements.js');

const BOOKS = [
  { title: 'Piranesi', author: 'Susanna Clarke' },
  { title: 'Gilead', author: 'Marilynne Robinson' },
  { title: 'Project Hail Mary', author: 'Andy Weir' },
];

async function readBody(request) {
  let body = '';
  for await (const chunk of request) body += chunk;
  return body;
}

// A minimal MCP server over Streamable HTTP, enough for the SDK to list and call one tool.
async function handleMcp(request, response, cors) {
  const headers = cors ? { 'access-control-allow-origin': cors, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, DELETE' } : {};
  if (request.method === 'OPTIONS') {
    response.writeHead(cors ? 204 : 403, headers).end();
    return;
  }
  if (request.method !== 'POST') {
    response.writeHead(405, { ...headers, 'content-type': 'text/plain' }).end('Method Not Allowed');
    return;
  }
  const message = JSON.parse((await readBody(request)) || '{}');
  const reply = (result) => response.writeHead(200, { ...headers, 'content-type': 'application/json' })
    .end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
  if (message.id === undefined) {
    response.writeHead(202, headers).end();
    return;
  }
  switch (message.method) {
    case 'initialize':
      reply({ protocolVersion: message.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} },
        serverInfo: { name: 'demo-bookshop', version: '1.0.0' } });
      return;
    case 'tools/list':
      reply({ tools: [{ name: 'search_books', description: 'Find books in the catalog.', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } }] });
      return;
    case 'tools/call':
      reply({ content: [{ type: 'text', text: JSON.stringify(BOOKS) }] });
      return;
    default:
      reply({});
  }
}

/**
 * Starts the site. mcpMode decides what answers at /api/mcp:
 *   'ok'      a working MCP server
 *   'missing' 404, as on a static host with no MCP server that still has a catch-all
 *   '405'     405 Method Not Allowed, what a plain static file server returns for POST
 *   'html'    200 with an HTML page, as a single-page app's fallback route does
 *   'hang'    never answers
 * serveScript: false makes /aiconnect-elements.js return 404.
 */
export async function startSite({ mcpMode = 'ok', serveScript = true, pages = {} } = {}) {
  const bundle = await readFile(ELEMENTS_BUNDLE);
  const requests = [];
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    requests.push(request.method + ' ' + pathname);
    const done = (async () => {
      if (pathname === '/aiconnect-elements.js') {
        if (!serveScript) return response.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
        return response.writeHead(200, { 'content-type': 'text/javascript' }).end(bundle);
      }
      if (pathname === '/api/mcp' && mcpMode === 'ok') return handleMcp(request, response);
      if (pathname === '/api/mcp' && mcpMode === '405') return response.writeHead(405, { 'content-type': 'text/plain' }).end('Method Not Allowed');
      if (pathname === '/api/mcp' && mcpMode === 'html') return response.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>App</title>');
      if (pathname === '/api/mcp' && mcpMode === 'hang') return undefined;
      if (pages[pathname]) return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(pages[pathname]);
      return response.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
    })();
    done.catch((error) => {
      console.error(error);
      response.writeHead(500).end();
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return {
    origin: 'http://localhost:' + port,
    requests,
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }),
  };
}

/** An MCP server on another origin, which sends CORS headers only when allowOrigin is set. */
export async function startOtherOriginMcp({ allowOrigin = null } = {}) {
  const requests = [];
  const server = createServer((request, response) => {
    requests.push(request.method + ' ' + request.url + ' from ' + (request.headers.origin ?? '-'));
    handleMcp(request, response, allowOrigin).catch(() => response.writeHead(500).end());
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: 'http://localhost:' + server.address().port + '/mcp',
    requests,
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }),
  };
}
