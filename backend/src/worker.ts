// NEXTUBE Cloudflare Workers Edge Scaffold
// Zero-Investment Policy: Paid services remain disabled unless explicitly enabled.

export interface Env {
  APP_NAME: string;
  ENABLE_PAID_SERVICES: string;
  JWT_SECRET?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    };
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (url.pathname === '/api/health') {
      return Response.json(
        {
          ok: true,
          runtime: 'cloudflare-workers-scaffold',
          app: env.APP_NAME || 'NEXTUBE',
          tagline: 'Your Videos. Your World.',
          developer: 'Developed by Puneet.',
          paidServicesEnabled: env.ENABLE_PAID_SERVICES === 'true',
          integrations: {
            whatsapp: 'awaiting_provider',
            email: 'awaiting_provider',
            firebaseAuth: 'awaiting_credentials',
            r2Storage: 'awaiting_credentials',
            aiLlm: 'local_fallback',
            payments: 'awaiting_provider',
          },
        },
        { headers: corsHeaders },
      );
    }
    return Response.json(
      {
        error: 'Cloudflare Worker edge adapter scaffolded. Use Node 22 server (src/server.ts) for local SQLite + Range streaming MVP or attach D1/R2 bindings to deploy.',
      },
      { status: 501, headers: corsHeaders },
    );
  },
};
