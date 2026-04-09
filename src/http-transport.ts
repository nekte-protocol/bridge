/**
 * Bridge HTTP Transport — Infrastructure Adapter
 *
 * Decouples HTTP server concerns from the NekteBridge domain.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { NekteRequest } from '@nekte/core';
import { WELL_KNOWN_PATH, createLogger, type LogLevel } from '@nekte/core';
import type { NekteBridge } from './bridge.js';

/** Maximum request body size in bytes (10 MB) */
const MAX_BODY_SIZE = 10 * 1024 * 1024;
/** Request timeout in milliseconds (30 seconds) */
const REQUEST_TIMEOUT_MS = 30_000;

export interface BridgeHttpTransportConfig {
  port: number;
  hostname?: string;
  logLevel?: LogLevel;
  /** Allowed CORS origins. Default: [] (no cross-origin requests) */
  allowedOrigins?: string[];
}

export interface BridgeHttpTransport {
  readonly server: Server;
  readonly port: number;
  close(): Promise<void>;
}

export function createBridgeHttpTransport(
  bridge: NekteBridge,
  config: BridgeHttpTransportConfig,
): Promise<BridgeHttpTransport> {
  const hostname = config.hostname ?? '0.0.0.0';
  const log = createLogger('nekte-bridge:http', config.logLevel);

  return new Promise((resolve) => {
    const allowedOrigins = new Set(config.allowedOrigins ?? []);

    const httpServer = createServer(async (req, res) => {
      // Request timeout to prevent Slowloris attacks
      req.setTimeout(REQUEST_TIMEOUT_MS, () => {
        if (!res.headersSent) sendJson(res, 408, { error: 'Request timeout' });
        req.destroy();
      });

      // CORS — restrict to allowed origins
      const origin = req.headers.origin;
      if (origin && allowedOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.setHeader('Access-Control-Max-Age', '3600');
      }

      if (req.method === 'OPTIONS') {
        res.writeHead(204).end();
        return;
      }

      // Agent Card
      if (req.url === WELL_KNOWN_PATH && req.method === 'GET') {
        sendJson(res, 200, bridge.agentCard(config.port));
        return;
      }

      // Health — minimal info only (no internal metrics)
      if (req.url === '/health' && req.method === 'GET') {
        sendJson(res, 200, { status: 'ok' });
        return;
      }

      // NEKTE JSON-RPC
      if (req.method === 'POST') {
        // Validate Content-Type
        const contentType = req.headers['content-type'];
        if (!contentType || !contentType.includes('application/json')) {
          sendJson(res, 415, { error: 'Unsupported Media Type: expected application/json' });
          return;
        }

        try {
          const body = await readBody(req);
          const request = JSON.parse(body) as NekteRequest;
          const response = await bridge.handleRequest(request);
          sendJson(res, 200, response);
        } catch (err) {
          const message =
            err instanceof Error && err.message === 'Request body too large'
              ? 'Request body too large'
              : 'Internal server error';
          const status = message === 'Request body too large' ? 413 : 500;
          sendJson(res, status, { jsonrpc: '2.0', id: 0, error: { code: -32000, message } });
        }
        return;
      }

      res.writeHead(404).end();
    });

    httpServer.listen(config.port, hostname, () => {
      log.info(`Bridge listening on http://${hostname}:${config.port}`);
      log.info(`Agent Card: http://${hostname}:${config.port}${WELL_KNOWN_PATH}`);
      log.info(`Health: http://${hostname}:${config.port}/health`);
      resolve({
        server: httpServer,
        port: config.port,
        close: () => new Promise<void>((r) => httpServer.close(() => r())),
      });
    });
  });
}

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    req.on('data', (chunk: Buffer | string) => {
      const len = typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length;
      size += len;
      if (size > MAX_BODY_SIZE) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      body += chunk;
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}
