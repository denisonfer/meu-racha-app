// Comparação de segredo das Edge Functions. Só Web APIs, para rodar no Deno e no bun.
const encoder = new TextEncoder();

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", encoder.encode(value))
  );
}

// Compara os hashes (tamanho fixo) sem retorno antecipado.
export async function sameSecret(
  received: string,
  expected: string
): Promise<boolean> {
  const [a, b] = await Promise.all([sha256(received), sha256(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
