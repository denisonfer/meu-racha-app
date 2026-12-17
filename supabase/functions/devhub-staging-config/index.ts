// Entrega ao DevHub do app a URL e a anon key do Homolog, mediante a chave secreta.
// Todo erro de quem chama é o mesmo 401 sem corpo, para não revelar nada.
import { sameSecret } from "../_shared/same-secret.ts";

const unauthorized = () => new Response(null, { status: 401 });

Deno.serve(async (req) => {
  const devhubKey = Deno.env.get("DEVHUB_KEY");
  const url = Deno.env.get("STAGING_SUPABASE_URL");
  const anonKey = Deno.env.get("STAGING_SUPABASE_ANON_KEY");
  if (!devhubKey || !url || !anonKey) {
    console.error("devhub-staging-config sem configuração completa");
    return new Response(null, { status: 500 });
  }

  if (req.method !== "POST") return unauthorized();
  const body = await req.json().catch(() => null);
  if (typeof body?.key !== "string") return unauthorized();
  if (!(await sameSecret(body.key, devhubKey))) return unauthorized();

  // Opcional: sem ela o app abre o Homolog, só sem a compra do Pro.
  const revenuecatKey = Deno.env.get("STAGING_REVENUECAT_KEY");
  return Response.json(
    revenuecatKey ? { url, anonKey, revenuecatKey } : { url, anonKey }
  );
});
