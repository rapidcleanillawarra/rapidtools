import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface RequestPayload {
  authUserId?: string | null;
  email?: string;
  password?: string;
}

interface PublicUserRow {
  id: string;
  auth_user_id: string | null;
  email: string;
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
}

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function extractAuthErrorStatus(err: unknown, fallback = 400): number {
  if (typeof err === "object" && err !== null && "status" in err) {
    const status = Number((err as { status?: number }).status);
    if (status >= 400 && status < 600) return status;
  }
  return fallback;
}

function extractAuthErrorCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" && code ? code : undefined;
  }
  return undefined;
}

function extractAuthErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === "object" && err !== null && "message" in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim()) return msg;
  }
  return fallback;
}

function isNotFoundError(err: unknown): boolean {
  const status = extractAuthErrorStatus(err, 0);
  const code = extractAuthErrorCode(err);
  return status === 404 || code === "user_not_found";
}

function deriveFullName(row: PublicUserRow): string {
  const explicit = (row.full_name ?? "").trim();
  if (explicit) return explicit;
  return [row.first_name, row.last_name]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" ")
    .trim();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json(405, { error: "Method Not Allowed" });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    return json(500, { error: "Server configuration is missing Supabase credentials." });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  // Defense-in-depth caller verification (gateway verify_jwt is also enabled)
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return json(401, { error: "Unauthorized. Please sign in again." });
  }

  const { data: callerData, error: callerError } = await supabaseAdmin.auth.getUser(token);
  const caller = callerData?.user;
  if (callerError || !caller || caller.is_anonymous) {
    return json(401, { error: "Unauthorized. Please sign in again." });
  }

  let body: RequestPayload;
  try {
    body = (await req.json()) as RequestPayload;
  } catch {
    return json(400, { error: "Invalid JSON payload.", code: "validation_failed" });
  }

  const password = body?.password;
  if (typeof password !== "string" || password.length < 6 || password.length > 256) {
    return json(400, {
      error: "Password must be between 6 and 256 characters long.",
      code: "weak_password",
    });
  }

  const targetAuthUserId = typeof body?.authUserId === "string" ? body.authUserId.trim() : "";
  const targetEmail = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";

  if (!targetAuthUserId && !targetEmail) {
    return json(400, {
      error: "A target user ID or email address is required.",
      code: "validation_failed",
    });
  }

  // 1. Try updating directly by authUserId when provided
  if (targetAuthUserId) {
    const { data, error } = await supabaseAdmin.auth.admin.updateUserById(targetAuthUserId, {
      password,
    });

    if (!error && data?.user) {
      return json(200, {
        ok: true,
        created: false,
        authUserId: data.user.id,
        email: data.user.email ?? targetEmail,
      });
    }

    if (error && !(isNotFoundError(error) && targetEmail)) {
      return json(extractAuthErrorStatus(error, 400), {
        error: extractAuthErrorMessage(error, "Failed to update user password."),
        code: extractAuthErrorCode(error),
      });
    }
  }

  // 2. Resolve target user by email
  const { data: profileData, error: profileError } = await supabaseAdmin
    .from("users")
    .select("id, auth_user_id, email, full_name, first_name, last_name")
    .ilike("email", targetEmail)
    .maybeSingle();

  if (profileError) {
    return json(500, { error: profileError.message });
  }

  const profileRow = (profileData as PublicUserRow | null) ?? null;

  if (profileRow?.auth_user_id) {
    const { data, error } = await supabaseAdmin.auth.admin.updateUserById(
      profileRow.auth_user_id,
      { password }
    );
    if (!error && data?.user) {
      return json(200, {
        ok: true,
        created: false,
        authUserId: data.user.id,
        email: data.user.email ?? profileRow.email,
      });
    }
    if (error) {
      return json(extractAuthErrorStatus(error, 400), {
        error: extractAuthErrorMessage(error, "Failed to update user password."),
        code: extractAuthErrorCode(error),
      });
    }
  }

  // Search auth.users by email across pages
  const perPage = 1000;
  let page = 1;
  let matchedAuthUser: { id: string; email?: string } | null = null;

  while (true) {
    const { data: listData, error: listError } = await supabaseAdmin.auth.admin.listUsers({
      page,
      perPage,
    });

    if (listError) {
      return json(extractAuthErrorStatus(listError, 500), {
        error: extractAuthErrorMessage(listError, "Failed to look up user account."),
        code: extractAuthErrorCode(listError),
      });
    }

    const users = listData?.users ?? [];
    const found = users.find((u) => (u.email ?? "").trim().toLowerCase() === targetEmail);
    if (found) {
      matchedAuthUser = found;
      break;
    }

    if (users.length < perPage) {
      break;
    }
    page += 1;
  }

  if (matchedAuthUser) {
    const { data, error } = await supabaseAdmin.auth.admin.updateUserById(matchedAuthUser.id, {
      password,
    });

    if (error || !data?.user) {
      return json(extractAuthErrorStatus(error, 400), {
        error: extractAuthErrorMessage(error, "Failed to update user password."),
        code: extractAuthErrorCode(error),
      });
    }

    if (profileRow && !profileRow.auth_user_id) {
      await supabaseAdmin
        .from("users")
        .update({ auth_user_id: data.user.id })
        .eq("id", profileRow.id);
    }

    return json(200, {
      ok: true,
      created: false,
      authUserId: data.user.id,
      email: data.user.email ?? targetEmail,
    });
  }

  // Create Auth login if user exists in public.users directory without an auth.users record
  if (profileRow) {
    const fullName = deriveFullName(profileRow);
    const { data: createdData, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: profileRow.email.trim(),
      password,
      email_confirm: true,
      user_metadata: fullName ? { full_name: fullName } : undefined,
    });

    if (createError || !createdData?.user) {
      return json(extractAuthErrorStatus(createError, 400), {
        error: extractAuthErrorMessage(createError, "Failed to create Supabase Auth account."),
        code: extractAuthErrorCode(createError),
      });
    }

    await supabaseAdmin
      .from("users")
      .update({ auth_user_id: createdData.user.id })
      .eq("id", profileRow.id);

    return json(200, {
      ok: true,
      created: true,
      authUserId: createdData.user.id,
      email: createdData.user.email ?? profileRow.email,
    });
  }

  return json(404, {
    error: "No registered user account found for that email address.",
    code: "user_not_found",
  });
});
