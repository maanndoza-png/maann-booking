import { createClient } from "npm:@supabase/supabase-js@2";

// Group chat invite link. Leave empty until there is one; the page then shows the waiting text.
const CHAT_URL = "https://m.me/j/zTbeka5k7f9Zg7kW/";
const OWNER_TO = "maanndoza@gmail.com";
const EVENT = "eastwood-2027-01-09";
const MAX_RSVPS = 500; // stops a bot from filling the table and the inbox

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const field = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

async function send(key: string, from: string, to: string, subject: string, html: string, replyTo: string) {
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, html, reply_to: replyTo }),
    });
    if (!r.ok) console.error("resend", r.status, (await r.text()).slice(0, 300));
    return r.ok;
  } catch (e) { console.error("resend", String(e)); return false; }
}
const wrap = (title: string, rows: [string, string][], foot: string) =>
  `<div style="font-family:system-ui,Arial,sans-serif;max-width:520px;margin:auto;padding:20px"><h2 style="margin:0 0 12px">${esc(title)}</h2><table style="width:100%;border-collapse:collapse">${rows.filter((r) => r[1]).map((r) => `<tr><td style="padding:6px 0;color:#666;width:34%">${esc(r[0])}</td><td style="padding:6px 0"><b>${esc(r[1])}</b></td></tr>`).join("")}</table>${foot}</div>`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method === "GET") return json({ ok: true, chatUrl: CHAT_URL });
  if (req.method !== "POST") return json({ ok: false, reason: "method" }, 405);
  try {
    const b = await req.json();
    if (field(b.website, 50)) return json({ ok: true, ref: "EW-000000", chatUrl: "" }); // honeypot
    const full_name = field(b.full_name, 100), email = field(b.email, 160).toLowerCase(), mobile = field(b.mobile, 30), business = field(b.business, 160);
    if (full_name.length < 2) return json({ ok: false, reason: "name" }, 400);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, reason: "email" }, 400);
    if (!/^[+0-9][0-9 ()-]{6,}$/.test(mobile)) return json({ ok: false, reason: "mobile" }, 400);

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { count, error: countErr } = await db.from("meetup_rsvps").select("id", { count: "exact", head: true }).eq("event", EVENT);
    if (countErr) return json({ ok: false, reason: "save_failed" }, 500);
    if ((count ?? 0) >= MAX_RSVPS) return json({ ok: false, reason: "full" }, 429);

    const ref = "EW-" + crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
    const ins = await db.from("meetup_rsvps").insert({ event: EVENT, ref, full_name, email, mobile, business: business || null });
    // Same email again: already on the list, so no second email and no details given back.
    if (ins.error?.code === "23505") return json({ ok: true, already: true, chatUrl: CHAT_URL });
    if (ins.error) { console.error("insert", ins.error.message); return json({ ok: false, reason: "save_failed" }, 500); }

    const key = Deno.env.get("RESEND_API_KEY");
    let emailed = false;
    if (key) {
      const addr = /<([^>]+)>/.exec(Deno.env.get("RESEND_FROM") ?? "")?.[1] ?? Deno.env.get("RESEND_FROM") ?? "onboarding@resend.dev";
      const from = `Business AI Philippines <${addr}>`;
      const [owner_emailed, guest_emailed] = await Promise.all([
        send(key, from, OWNER_TO, `New RSVP: ${full_name} (Eastwood meetup, Jan 9)`,
          wrap("New RSVP for the Eastwood meetup", [["Name", full_name], ["Mobile", mobile], ["Email", email], ["Business", business], ["RSVP code", ref], ["Total RSVPs", String((count ?? 0) + 1)]], `<p style="color:#666">Reply to this email to write to them directly.</p>`), email),
        send(key, from, email, `Your RSVP for the Eastwood City Founders Meetup (${ref})`,
          wrap("You're on the list!", [["Event", "Eastwood City Founders Meetup"], ["When", "Saturday, January 9, 2027, 10:00 AM"], ["Where", "Denny's Eastwood City"], ["Admission", "Free, order at the venue"], ["RSVP code", ref]],
            (CHAT_URL ? `<p style="margin:18px 0"><a href="${esc(CHAT_URL)}" style="background:#f2c230;color:#170d2e;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:700">Join the group chat</a></p><p>Then say <b>Meetup in Eastwood</b> in the chat.</p>` : "") +
            `<p style="color:#666">Can't make it or have a question? Just reply to this email.</p>`), OWNER_TO),
      ]);
      emailed = guest_emailed;
      await db.from("meetup_rsvps").update({ owner_emailed, guest_emailed }).eq("ref", ref);
    }
    return json({ ok: true, ref, emailed, chatUrl: CHAT_URL });
  } catch (e) { console.error(String(e)); return json({ ok: false, reason: "error" }, 500); }
});
