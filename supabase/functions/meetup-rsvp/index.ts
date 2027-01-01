import { createClient } from "npm:@supabase/supabase-js@2";

// Group chat invite link. Leave empty until there is one; the page then shows the waiting text.
const CHAT_URL = "https://m.me/j/zTbeka5k7f9Zg7kW/";
const OWNER_TO = "maanndoza@gmail.com";
const EVENT = "eastwood-2027-01-09";
const CAP = 15; // confirmed seats; after that people can only join the waitlist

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
  if (req.method !== "GET" && req.method !== "POST") return json({ ok: false, reason: "method" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  try {
    if (req.method === "GET") { // seats left, and with ?ref= the status of that RSVP
      const { data, error } = await db.from("meetup_rsvps").select("ref, status").eq("event", EVENT);
      if (error) throw error;
      const confirmed = data.filter((r) => r.status === "confirmed").length, ref = new URL(req.url).searchParams.get("ref");
      const status = ref ? data.find((r) => r.ref === ref)?.status ?? null : null;
      return json({ ok: true, cap: CAP, left: confirmed < data.length ? 0 : Math.max(0, CAP - confirmed), status, chatUrl: status === "confirmed" ? CHAT_URL : "" });
    }
    const b = await req.json();
    if (field(b.website, 50)) return json({ ok: true, ref: "EW-000000", status: "confirmed", chatUrl: "" }); // honeypot
    const full_name = field(b.full_name, 100), email = field(b.email, 160).toLowerCase(), mobile = field(b.mobile, 30), business = field(b.business, 160);
    if (full_name.length < 2) return json({ ok: false, reason: "name" }, 400);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, reason: "email" }, 400);
    if (!/^[+0-9][0-9 ()-]{6,}$/.test(mobile)) return json({ ok: false, reason: "mobile" }, 400);

    const ref = "EW-" + crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
    const { data: res, error } = await db.rpc("meetup_rsvp_join", { p_event: EVENT, p_cap: CAP, p_ref: ref, p_name: full_name, p_email: email, p_mobile: mobile, p_business: business || null, p_waitlist: b.waitlist === true });
    if (error) { console.error("join", error.message); return json({ ok: false, reason: "save_failed" }, 500); }
    if (res.result === "closed") return json({ ok: false, reason: "closed" }, 429);
    if (res.result === "full") return json({ ok: false, reason: "full" }, 409); // the page then offers the waitlist
    const status: string = res.status, waiting = status === "waitlist", chatUrl = waiting ? "" : CHAT_URL;
    // Same email again: already on the list, so no second email and no details given back.
    if (res.result === "already") return json({ ok: true, already: true, status, chatUrl });

    const key = Deno.env.get("RESEND_API_KEY");
    let emailed = false;
    if (key) {
      const addr = /<([^>]+)>/.exec(Deno.env.get("RESEND_FROM") ?? "")?.[1] ?? Deno.env.get("RESEND_FROM") ?? "onboarding@resend.dev";
      const from = `Business AI Philippines <${addr}>`;
      const [owner_emailed, guest_emailed] = await Promise.all([
        send(key, from, OWNER_TO, `${waiting ? "Waitlist" : "New RSVP"}: ${full_name} (Eastwood meetup, Jan 9)`,
          wrap(waiting ? "New waitlist sign-up for the Eastwood meetup" : "New RSVP for the Eastwood meetup", [["Name", full_name], ["Mobile", mobile], ["Email", email], ["Business", business], ["RSVP code", ref], ["Confirmed", `${res.confirmed} of ${CAP}`], ["Waitlist", String(res.waitlist)]], `<p style="color:#666">Reply to this email to write to them directly.</p>`), email),
        send(key, from, email, waiting ? `You're on the waitlist: Eastwood City Founders Meetup (${ref})` : `Your RSVP for the Eastwood City Founders Meetup (${ref})`,
          wrap(waiting ? "You're on the waitlist" : "You're on the list!", [["Event", "Eastwood City Founders Meetup"], ["When", "Saturday, January 9, 2027, 10:00 AM"], ["Where", "Denny's Eastwood City"], ["Admission", "Free, order at the venue"], ["RSVP code", ref]],
            (waiting ? `<p>All ${CAP} seats are taken. MaAnn will contact you if a seat opens.</p>` : chatUrl ? `<p style="margin:18px 0"><a href="${esc(chatUrl)}" style="background:#f2c230;color:#170d2e;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:700">Join the group chat</a></p><p>Then say <b>Meetup in Eastwood</b> in the chat.</p>` : "") +
            `<p style="color:#666">Can't make it or have a question? Just reply to this email.</p>`), OWNER_TO),
      ]);
      emailed = guest_emailed;
      await db.from("meetup_rsvps").update({ owner_emailed, guest_emailed }).eq("ref", ref);
    }
    return json({ ok: true, ref, status, emailed, chatUrl });
  } catch (e) { console.error(String(e)); return json({ ok: false, reason: "error" }, 500); }
});
