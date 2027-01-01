import { DurableObject } from 'cloudflare:workers';

/**
 * Dormant stub kept after extracting the card game to CardSlop so existing
 * Durable Object storage is not deleted until an explicit deleted_classes
 * migration is requested.
 */
export class UnoRoom extends DurableObject {
  async fetch(): Promise<Response> {
    return new Response(
      JSON.stringify({
        error: 'Moved to CardSlop',
        url: 'https://snehashis365.github.io/CardSlop/',
      }),
      {
        status: 410,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        },
      }
    );
  }
}
