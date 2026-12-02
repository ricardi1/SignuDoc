import { readUserAvatar } from "@/lib/user-avatar";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;

  try {
    const avatar = await readUserAvatar(id);
    if (!avatar) {
      return new Response(null, {
        headers: { "cache-control": "private, max-age=60" },
        status: 404,
      });
    }

    return new Response(Buffer.from(avatar.bytes), {
      headers: {
        "cache-control": "private, max-age=3600",
        "content-disposition": "inline",
        "content-length": String(avatar.bytes.byteLength),
        "content-security-policy": "default-src 'none'; sandbox",
        "content-type": avatar.contentType,
        "x-content-type-options": "nosniff",
      },
      status: 200,
    });
  } catch {
    return new Response(null, {
      headers: { "cache-control": "no-store" },
      status: 500,
    });
  }
}
