// Chamada pelo banco via pg_net (private.post_read_receipt), em três modos:
// {receipt_id} lê o comprovante, {sweep} faz a limpeza dos 30 dias e
// {purge_profile_id} apaga a pasta de quem apagou a conta.
// A IA só extrai; quem decide é o domínio (compareReceipt) e o settle_receipt.
import { Buffer } from "node:buffer";
import Anthropic from "npm:@anthropic-ai/sdk@1.20.0";
import { createClient } from "npm:@supabase/supabase-js@2.117.1";
import { compareReceipt } from "../_shared/domain-receipt.js";
import { sameSecret } from "../_shared/same-secret.ts";
import {
  parseExtraction,
  RECEIPT_SCHEMA,
  RECEIPT_SYSTEM,
  toSettleArgs,
} from "./extract.ts";

const BUCKET = "receipts";
// Dentro dos 60 s do pg_net, com folga para o settle_receipt.
const AI_DEADLINE_MS = 50_000;
const AI_RETRY_WAIT_MS = 2_000;
// Teto de caminhos por chamada de remoção da API do Storage.
const REMOVE_BATCH = 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const unauthorized = () => new Response(null, { status: 401 });
const ok = () => new Response(null, { status: 200 });

function missingConfig(name: string) {
  console.error("read-receipt sem configuração:", name);
  return new Response(null, { status: 500 });
}

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

async function removeObjects(paths: string[]) {
  for (let i = 0; i < paths.length; i += REMOVE_BATCH) {
    const { error } = await supabase.storage
      .from(BUCKET)
      .remove(paths.slice(i, i + REMOVE_BATCH));
    if (error) throw error;
  }
}

async function sweep(paths: string[]) {
  await removeObjects(paths);
  const { error } = await supabase.rpc("scrub_receipts", { p_paths: paths });
  if (error) throw error;
}

async function purge(profileId: string) {
  // Lista sempre do começo: cada página apagada tira os nomes da próxima listagem.
  let previous = "";
  for (;;) {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .list(profileId, { limit: REMOVE_BATCH });
    if (error) throw error;
    const paths = data.filter((o) => o.id).map((o) => `${profileId}/${o.name}`);
    if (paths.length === 0) return;
    // A mesma página de novo: a remoção não apagou nada, e o laço não acabaria.
    const page = paths.join("\n");
    if (page === previous) {
      console.error("purge sem progresso", profileId);
      return;
    }
    previous = page;
    await removeObjects(paths);
  }
}

// Em 429 ou 5xx, espera 2 s e tenta uma vez mais. Passou do prazo, lança, e o
// cron da leitura presa põe na fila.
async function askModel(client: Anthropic, imageBase64: string) {
  const signal = AbortSignal.timeout(AI_DEADLINE_MS);
  const request = () =>
    client.messages.create(
      {
        model: "claude-haiku-5-5",
        max_tokens: 16000,
        system: RECEIPT_SYSTEM,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: "image/jpeg",
                  data: imageBase64,
                },
              },
              { type: "text", text: "Extraia os campos deste comprovante." },
            ],
          },
        ],
        output_config: {
          format: { type: "json_schema", schema: RECEIPT_SCHEMA },
        },
      },
      { signal }
    );
  try {
    return await request();
  } catch (error) {
    const status = error instanceof Anthropic.APIError ? error.status : null;
    if (status !== 429 && !(status && status >= 500)) throw error;
    console.error("IA respondeu", status, "- nova tentativa");
    await new Promise((resolve) => setTimeout(resolve, AI_RETRY_WAIT_MS));
    signal.throwIfAborted();
    return await request();
  }
}

async function readReceipt(receiptId: string, apiKey: string) {
  const { data: receipt, error } = await supabase
    .from("payment_receipt")
    .select(
      "id, racha_id, profile_id, object_path, status, image_deleted_at, expected_amount, expected_pix_key, expected_pix_key_type, expected_holder, window_start, window_end"
    )
    .eq("id", receiptId)
    .maybeSingle();
  if (error) throw error;
  // Linha apagada, já decidida ou sem imagem: a IA não teria o que mudar.
  if (!receipt || receipt.status !== "reading" || receipt.image_deleted_at) {
    console.log("comprovante ignorado", receiptId);
    return;
  }

  const { data: image, error: imageError } = await supabase.storage
    .from(BUCKET)
    .download(receipt.object_path);
  if (imageError || !image) {
    console.log("imagem não encontrada", receiptId);
    return;
  }

  const { data: player, error: playerError } = await supabase
    .from("profile")
    .select("display_name")
    .eq("id", receipt.profile_id)
    .maybeSingle();
  if (playerError) throw playerError;

  const { data: members, error: membersError } = await supabase
    .from("member")
    .select("profile(display_name)")
    .eq("racha_id", receipt.racha_id)
    .eq("is_active", true)
    .neq("profile_id", receipt.profile_id);
  if (membersError) throw membersError;

  const response = await askModel(
    new Anthropic({ apiKey, maxRetries: 0 }),
    Buffer.from(await image.arrayBuffer()).toString("base64")
  );
  const extraction = parseExtraction(response);
  const check = compareReceipt(
    {
      amount: receipt.expected_amount,
      pixKey: receipt.expected_pix_key,
      pixKeyType: receipt.expected_pix_key_type,
      holder: receipt.expected_holder,
      windowStart: receipt.window_start,
      windowEnd: receipt.window_end,
      playerName: player?.display_name ?? "",
      otherMemberNames: members
        .map(
          (m) => (m.profile as { display_name?: string } | null)?.display_name
        )
        .filter((name): name is string => !!name),
    },
    extraction
  );

  const { error: settleError } = await supabase.rpc("settle_receipt", {
    p_receipt_id: receiptId,
    ...toSettleArgs(extraction, check),
  });
  if (settleError) throw settleError;
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("RECEIPT_READ_SECRET");
  if (!secret) return missingConfig("RECEIPT_READ_SECRET");
  const received = req.headers.get("x-receipt-secret");
  if (received === null || !(await sameSecret(received, secret))) {
    return unauthorized();
  }

  const body = await req.json().catch(() => null);
  try {
    if (typeof body?.receipt_id === "string" && UUID.test(body.receipt_id)) {
      const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
      if (!apiKey) return missingConfig("ANTHROPIC_API_KEY");
      await readReceipt(body.receipt_id, apiKey);
      return ok();
    }
    if (
      Array.isArray(body?.sweep) &&
      body.sweep.every((p: unknown) => typeof p === "string")
    ) {
      if (body.sweep.length > 0) await sweep(body.sweep);
      return ok();
    }
    if (
      typeof body?.purge_profile_id === "string" &&
      UUID.test(body.purge_profile_id)
    ) {
      await purge(body.purge_profile_id);
      return ok();
    }
    return new Response(null, { status: 400 });
  } catch (error) {
    // Só o tipo, o código e o status: a mensagem e os detalhes do Postgres podem
    // trazer a linha com o pagador, o recebedor e a chave.
    const { name, code, status } = (error ?? {}) as {
      name?: string;
      code?: string;
      status?: number;
    };
    console.error("read-receipt falhou", {
      receiptId: typeof body?.receipt_id === "string" ? body.receipt_id : null,
      name,
      code,
      status,
    });
    return new Response(null, { status: 500 });
  }
});
