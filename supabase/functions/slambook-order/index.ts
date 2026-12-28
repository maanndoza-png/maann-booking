import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const OK_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

async function send(key: string, from: string, to: string, subject: string, html: string, replyTo?: string) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  return r.ok;
}
const wrap = (title: string, rows: [string, string][], foot: string, link?: string) =>
  `<div style="font-family:system-ui,Arial,sans-serif;max-width:520px;margin:auto;padding:20px"><h2 style="margin:0 0 12px">${esc(title)}</h2><table style="width:100%;border-collapse:collapse">${rows.filter((r) => r[1]).map((r) => `<tr><td style="padding:6px 0;color:#666;width:36%">${esc(r[0])}</td><td style="padding:6px 0"><b>${esc(r[1])}</b></td></tr>`).join("")}</table>${link ? `<p style="margin:16px 0"><a href="${esc(link)}" style="background:#d4a62a;color:#1a1405;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:700">Open payment proof</a></p>` : ""}<p style="color:#666;margin-top:18px">${esc(foot)}</p></div>`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, reason: "post_only" }, 405);
  try {
    const form = await req.formData();
    if (String(form.get("website") ?? "") !== "") return json({ ok: true, ref: "SB-000000" }); // honeypot
    const name = String(form.get("full_name") ?? "").trim().slice(0, 120);
    const mobile = String(form.get("mobile") ?? "").trim().slice(0, 30);
    const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 160);
    const affiliate = /^[A-Z0-9_-]{2,30}$/.exec(String(form.get("affiliate") ?? "").trim().toUpperCase())?.[0];
    const file = form.get("proof");
    if (name.length < 2) return json({ ok: false, reason: "name" }, 400);
    if (!/^[+0-9][0-9 ()-]{6,}$/.test(mobile)) return json({ ok: false, reason: "mobile" }, 400);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, reason: "email" }, 400);
    if (!(file instanceof File) || file.size === 0) return json({ ok: false, reason: "proof_missing" }, 400);
    const ext = OK_TYPES[file.type];
    if (!ext) return json({ ok: false, reason: "proof_type" }, 400);
    if (file.size > 5 * 1024 * 1024) return json({ ok: false, reason: "proof_size" }, 400);

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    // Simple abuse guard: at most 4 submissions per email per hour.
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await db.from("slambook_orders").select("id", { count: "exact", head: true }).eq("email", email).gte("created_at", since);
    if ((count ?? 0) >= 4) return json({ ok: false, reason: "too_many" }, 429);

    const ref = "SB-" + crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
    const path = `${new Date().toISOString().slice(0, 10)}/${ref}.${ext}`;
    const up = await db.storage.from("slambook-proofs").upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) return json({ ok: false, reason: "upload_failed" }, 500);
    const ins = await db.from("slambook_orders").insert({ ref, full_name: name, mobile, email, proof_path: path, ...(affiliate ? { affiliate } : {}) });
    if (ins.error) return json({ ok: false, reason: "save_failed" }, 500);

    // Emails (best effort: the order is already saved).
    let ownerEmailed = false, customerEmailed = false;
    const key = Deno.env.get("RESEND_API_KEY");
    if (key) {
      const from = Deno.env.get("RESEND_FROM") || "Slam Book <onboarding@resend.dev>";
      const { data: admin } = await db.from("profiles").select("email,contact_email").eq("role", "admin").order("created_at").limit(1).maybeSingle();
      const ownerTo = Deno.env.get("OWNER_EMAIL") || admin?.contact_email || admin?.email || "";
      const signed = await db.storage.from("slambook-proofs").createSignedUrl(path, 60 * 60 * 24 * 7);
      const rows: [string, string][] = [["Reference", ref], ["Name", name], ["Mobile", mobile], ["Email", email], ["Amount", "₱1,999"]];
      try { if (ownerTo) ownerEmailed = await send(key, from, ownerTo, `New Slam Book payment ${ref} – ${name}`, wrap("New payment proof received", rows, "The link works for 7 days. The file is also saved in your private storage.", signed.data?.signedUrl), email); } catch (_e) { /* ignore */ }
      try { customerEmailed = await send(key, from, email, `We received your payment ${ref}`, wrap(`Thank you, ${name}!`, rows.slice(0, 2).concat([["Amount", "₱1,999"]]), "We received your payment proof and will confirm your Slam Book access shortly. Keep your reference number.")); } catch (_e) { /* ignore */ }
      await db.from("slambook_orders").update({ owner_emailed: ownerEmailed, customer_emailed: customerEmailed }).eq("ref", ref);
    }
    return json({ ok: true, ref, ownerEmailed, customerEmailed });
  } catch (_e) {
    return json({ ok: false, reason: "error" }, 500);
  }
});
