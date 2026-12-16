import { senderConfigured, preferences, places } from '../../../functions/_lib/push/common.js';
import { claim, finish } from '../../../functions/_lib/push/store.js';
import { sendPush } from '../../../functions/_lib/push/transport.js';
import {
  fetchAlerts,
  deliveryKey,
  eligible,
  payload,
} from '../../../functions/_lib/push/alerts.js';
import { queryBudget } from '../../../functions/_lib/push/budget.js';
// Independent delivery leases and stable notification tags bound crash retries.
export async function poll(env, { now = Date.now(), fetcher = fetch, sender = sendPush } = {}) {
  if (!senderConfigured(env)) throw new Error('push_not_configured');
  const database = env.PUSH_DB;
  // An unused service performs no scheduler or ledger writes.
  if (!(await database.prepare('SELECT id FROM push_subscriptions LIMIT 1').first())) {
    if (
      await database
        .prepare('SELECT key FROM push_limits WHERE expires_at<? LIMIT 1')
        .bind(now)
        .first()
    )
      await database.prepare('DELETE FROM push_limits WHERE expires_at<?').bind(now).run();
    return { checked: 0, failures: 0 };
  }
  const run = await database
    .prepare(
      `INSERT INTO push_scheduler(name,cursor,lease_until) VALUES ('poll','',?) ON CONFLICT(name) DO UPDATE SET lease_until=excluded.lease_until WHERE lease_until<=? RETURNING cursor`,
    )
    .bind(now + 120000, now)
    .first();
  if (!run) return { busy: true };
  let cursor = run.cursor,
    count = 0,
    failures = 0;
  const grids = new Map(),
    started = Date.now();
  const budget = queryBudget(database, 43),
    db = budget.db;
  let sends = 0;
  let deferred = false;
  const exhausted = () => Date.now() - started > 40000 || budget.remaining() < 4;
  try {
    let rows = (
      await db
        .prepare(
          'SELECT * FROM push_subscriptions WHERE id>? AND expires_at>? ORDER BY id LIMIT 50',
        )
        .bind(cursor, now)
        .all()
    ).results;
    if (!rows.length && cursor) {
      cursor = '';
      rows = (
        await db
          .prepare('SELECT * FROM push_subscriptions WHERE expires_at>? ORDER BY id LIMIT 50')
          .bind(now)
          .all()
      ).results;
    }
    subscriptions: for (const row of rows) {
      if (exhausted() || sends >= 5) {
        deferred = true;
        break;
      }
      let error = '';
      try {
        const prefs = preferences(JSON.parse(row.preferences_json)),
          locations = places(JSON.parse(row.locations_json));
        let dead = false;
        let settled;
        for (const place of locations) {
          if (exhausted()) {
            deferred = true;
            break subscriptions;
          }
          const point = place.lat + ',' + place.lon;
          if (!grids.has(point)) grids.set(point, fetchAlerts(place, fetcher, now));
          let alerts;
          try {
            alerts = await grids.get(point);
          } catch (failure) {
            error = /^nws_(?:\d+|invalid)$/.test(failure.message) ? failure.message : 'check_failed';
            continue;
          }
          for (const alert of alerts) {
            if (!eligible(alert, prefs, now) || alert.expires - Date.now() < 1000) continue;
            if (exhausted()) {
              deferred = true;
              break subscriptions;
            }
            // On resume, a single read skips settled deliveries even when a
            // subscription has more active alerts than the per-run budget.
            if (!settled) {
              const result = await db.prepare(
                `SELECT delivery_key FROM push_deliveries WHERE subscription_id=?
                 AND (status='accepted' OR attempts>=5 OR lease_until>? OR next_attempt_at>?)`,
              ).bind(row.id, now, now).all();
              settled = new Set(result.results.map(delivery => delivery.delivery_key));
            }
            const key = await deliveryKey(alert, place, prefs);
            if (settled.has(key)) continue;
            if (sends >= 5) {
              deferred = true;
              break subscriptions;
            }
            const lease = await claim(
                db,
                row.id,
                key,
                'alert',
                Date.now(),
                place.name + ' · ' + alert.event,
              );
            if (!lease) continue;
            try {
              const ttl = Math.floor((alert.expires - Date.now()) / 1000);
              if (ttl <= 0) continue;
              sends++;
              const status = await sender(
                { endpoint: row.endpoint, keys: JSON.parse(row.keys_json) },
                payload(alert, place, key),
                env,
                { ttl, urgency: alert.urgency === 'Immediate' ? 'high' : 'normal', fetcher },
              );
              if (status === 410 || status === 404) {
                await db.prepare('DELETE FROM push_subscriptions WHERE id=?').bind(row.id).run();
                dead = true;
                break;
              }
              const accepted = status >= 200 && status < 300;
              await finish(
                db,
                row.id,
                key,
                accepted ? 'accepted' : 'failed',
                accepted ? '' : 'push_' + status,
                lease.attempts,
              );
              if (!accepted) error = 'push_' + status;
              settled.add(key);
            } catch {
              await finish(db, row.id, key, 'failed', 'transport_error', lease.attempts);
              error = 'transport_error';
              settled.add(key);
            }
          }
          if (dead) break;
        }
      } catch (e) {
        error = /^nws_\d+$|^nws_invalid$/.test(e.message) ? e.message : 'check_failed';
      }
      if (error) {
        failures++;
        console.warn('push_subscription_check_failed', { code: error });
      }
      if (
        !row.last_checked_at ||
        now - row.last_checked_at >= 300000 ||
        (row.last_error || '') !== error
      )
        await db
          .prepare('UPDATE push_subscriptions SET last_checked_at=?,last_error=? WHERE id=?')
          .bind(Date.now(), error || null, row.id)
          .run();
      cursor = row.id;
      count++;
    }
    await database.batch([
      database.prepare('DELETE FROM push_subscriptions WHERE expires_at<=?').bind(now),
      database.prepare('DELETE FROM push_deliveries WHERE created_at<?').bind(now - 7 * 86400000),
      database.prepare('DELETE FROM push_limits WHERE expires_at<?').bind(now),
    ]);
  } finally {
    await database
      .prepare("UPDATE push_scheduler SET cursor=?,lease_until=0 WHERE name='poll'")
      .bind(cursor)
      .run();
  }
  console.log('push_poll_complete', { checked: count, failures, deferred });
  return { checked: count, failures, deferred };
}
