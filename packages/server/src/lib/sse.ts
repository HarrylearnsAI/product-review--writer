import type { Response } from 'express';

export function initSse(res: Response): void {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.flushHeaders?.();
}

export function sendEvent(res: Response, event: string, data: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function sendComment(res: Response, text: string): void {
  if (res.writableEnded || res.destroyed) return;
  res.write(`: ${text}\n\n`);
}

export function endSse(res: Response): void {
  if (!res.writableEnded) res.end();
}
