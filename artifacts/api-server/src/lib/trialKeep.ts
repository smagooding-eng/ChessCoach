// Keeping Pro trial members (checked every 30 minutes):
//  - Day 1: a notice that their latest game has a full Pro Report, linking straight to it,
//    so they see what Pro does while it's still free.
//  - The reminder they asked for on the "before you go" screen ("remind me the day before
//    it ends"): one email and notice about a day before the trial ends. Only for members who
//    asked; nobody else gets a trial-ending message from us.
import { db, emailDripLogTable } from "@workspace/db";
import { sql } from "drizzle-orm";
import { emailLayout, emailP, EMAIL } from "./emailTheme";
import { sendEmail } from "./email";
import { trackHtml } from "./emailTracking";
import { notifyUser } from "./notify";
import { logger } from "./logger";

function rowsOf<T>(r: unknown): T[] { return Array.isArray(r) ? r as T[] : ((r as { rows?: T[] })?.rows ?? []); }
const firstName = (s: string | null) => (s || "").trim().split(/\s+/)[0] || null;

async function dayOneNotices(): Promise<void> {
  const list = rowsOf<{ id: string; hours: number }>(await db.execute(sql`
    SELECT u.id, extract(epoch FROM now() - to_timestamp(s.created::bigint)) / 3600.0 AS hours
    FROM users u JOIN stripe.subscriptions s ON s.id = u.stripe_subscription_id
    WHERE s.status::text = 'trialing'
      AND to_timestamp(s.created::bigint) BETWEEN now() - interval '36 hours' AND now() - interval '2 hours'
      AND NOT EXISTS (SELECT 1 FROM email_drip_log d WHERE d.user_id = u.id AND d.drip_type = 'trial_day1')
    LIMIT 50`));
  for (const u of list) {
    try {
      const [g] = rowsOf<{ id: number }>(await db.execute(sql`
        SELECT id FROM games WHERE user_id = ${u.id} AND review_data::jsonb->>'aiCoach' = 'true' AND platform IS DISTINCT FROM 'bot'
        ORDER BY played_at DESC NULLS LAST LIMIT 1`));
      if (g) {
        await notifyUser(u.id, { title: "Your Pro Report is ready", body: "Your latest game has a full Pro Report: where it was decided, your mistake patterns and every turning point.", url: `/games/${g.id}?view=report`, kind: "pro", tag: "cs:trial-day1" });
      } else if (Number(u.hours) >= 20) {
        await notifyUser(u.id, { title: "Your Pro coach is ready", body: "Open any game and tap Start review: the coach explains every move, then gives you the full Pro Report.", url: "/games", kind: "pro", tag: "cs:trial-day1" });
      } else continue; // no coached game yet: try again on a later run
      await db.insert(emailDripLogTable).values({ userId: u.id, dripType: "trial_day1" }).onConflictDoNothing();
      logger.info({ userId: u.id, game: g?.id ?? null }, "[trial-keep] Day-1 notice sent");
    } catch (err) { logger.warn({ err, userId: u.id }, "[trial-keep] Day-1 notice failed"); }
  }
}

export function trialReminderHtml(name: string | null): string {
  return emailLayout({
    preheader: "You asked us to remind you: your free Pro trial ends in about a day.",
    badge: "Trial reminder",
    title: name ? `${name}, your Pro trial ends tomorrow` : "Your Pro trial ends tomorrow",
    subtitle: "You asked us to remind you, so here it is.",
    body: [
      emailP("Your free ChessScout.net Pro trial ends in about 24 hours. If you keep it, Pro continues on the plan you chose and your card is charged then.", { center: true }),
      emailP("Before it ends, open a few of your games: the coach explains every move, and each game has a full Pro Report with where it was decided and the mistakes you repeat.", { center: true }),
      emailP("Don't want to continue? Cancel before then in Settings &rarr; Subscription. Cancelling during the trial ends Pro right away, and you won't be charged.", { center: true, size: 13, mb: 22 }),
    ].join(""),
    cta: { label: "Manage my trial &rarr;", href: `${EMAIL.site}/subscription` },
    afterCta: `<p style="margin:14px 0 0;text-align:center;font-size:13px;color:${EMAIL.muted};"><a href="${EMAIL.site}/games" style="color:${EMAIL.green};font-weight:700;">Open my games &rarr;</a></p>`,
    footerNote: "You're getting this because you asked for a reminder before your ChessScout.net Pro trial ends. It's sent once.",
  });
}

async function askedReminders(): Promise<void> {
  const { ensureTrialReminders } = await import("../routes/stripe");
  await ensureTrialReminders();
  const list = rowsOf<{ user_id: string; email: string | null; first_name: string | null }>(await db.execute(sql`
    SELECT r.user_id, u.email, u.first_name
    FROM trial_reminders r JOIN users u ON u.id = r.user_id JOIN stripe.subscriptions s ON s.id = r.subscription_id
    WHERE r.sent_at IS NULL AND s.status::text = 'trialing' AND COALESCE(s.cancel_at_period_end, false) = false
      AND r.trial_end > now() AND r.trial_end <= now() + interval '26 hours'
    LIMIT 50`));
  for (const r of list) {
    try {
      // Marked first, so a failure part-way can never send it twice.
      await db.execute(sql`UPDATE trial_reminders SET sent_at = now() WHERE user_id = ${r.user_id}`);
      const name = firstName(r.first_name);
      if (r.email) {
        const subject = name ? `${name}, your Pro trial ends tomorrow` : "Your Pro trial ends tomorrow";
        const html = await trackHtml(trialReminderHtml(name), { kind: "drip", template: "trial_reminder", email: r.email, userId: r.user_id, subject });
        await sendEmail({ to: r.email, subject, html });
      }
      await notifyUser(r.user_id, { title: "Your Pro trial ends tomorrow", body: "You asked for a reminder. Keep Pro, or cancel in Settings before it ends so you aren't charged.", url: "/subscription", kind: "pro", tag: "cs:trial-reminder" });
      logger.info({ userId: r.user_id }, "[trial-keep] Asked-for reminder sent");
    } catch (err) { logger.warn({ err, userId: r.user_id }, "[trial-keep] Reminder failed"); }
  }
}

export async function runTrialKeep(): Promise<void> {
  for (const [name, run] of [["day1", dayOneNotices], ["reminders", askedReminders]] as const) {
    try { await run(); } catch (err) { logger.warn({ err, step: name }, "[trial-keep] step failed"); }
  }
}
