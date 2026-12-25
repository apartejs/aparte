import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

/** A Node request as a Web `Request`, aborted when the browser goes away: Stop reaches the command. */
function toRequest(req: IncomingMessage, res: ServerResponse): Request {
    const closed = new AbortController();
    res.on('close', () => { if (!res.writableFinished) closed.abort(); });
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
    return new Request(`http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`, {
        method: req.method, headers, signal: closed.signal,
        ...(req.method === 'POST' ? { body: Readable.toWeb(req) as ReadableStream<Uint8Array>, duplex: 'half' } : {}),
    } as RequestInit);
}

/** Mounts `server/endpoint.ts` at `/agent`, so that `pnpm dev` is the page and the agent in one process. */
const agent: Plugin = {
    name: 'agent',
    configureServer(server) {
        server.middlewares.use('/agent', (req, res) => {
            void (async () => {
                try {
                    const { handle } = await server.ssrLoadModule('/server/endpoint.ts') as { handle(request: Request): Promise<Response> };
                    const response = await handle(toRequest(req, res));
                    res.writeHead(response.status, Object.fromEntries(response.headers));
                    if (response.body) for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk);
                } catch (error) {
                    server.config.logger.error(String(error));
                    if (!res.headersSent) res.statusCode = 500;
                }
                res.end();
            })();
        });
    },
};

export default defineConfig({
    plugins: [agent],
    // This machine alone: whoever reaches this server can ask for a command.
    // And what the agent writes is no source of this page: watched, its `tsconfig.json` would reload it.
    server: { host: '127.0.0.1', port: 5190, strictPort: true, watch: { ignored: ['**/playground/**'] } },
    // In this repository, aparté's packages are read from their sources. In a copy of yours, take `resolve` out.
    resolve: {
        conditions: ['@aparte-workspace/source', 'module', 'browser', 'development|production'],
        alias: [
            { find: '@aparte/kit/styles.css', replacement: fileURLToPath(new URL('../../../packages/plugins/kit/src/styles/bundle.css', import.meta.url)) },
            { find: '@aparte/core/styles.css', replacement: fileURLToPath(new URL('../../../packages/core/src/styles/bundle.css', import.meta.url)) },
        ],
    },
});
