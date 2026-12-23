import { describe, expect, it } from 'vitest';
import { buildPushMessage, classifyPushFailure, sanitizePushText, subscriptionId, validatePushSubscription } from '../../functions/src/webPush';

const goodSub = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
  keys: { p256dh: 'B'.repeat(87) + '=', auth: 'a'.repeat(22) },
};

describe('push subscriptions', () => {
  it('accepts a well-formed subscription', () => {
    expect(validatePushSubscription(goodSub)).toEqual(goodSub);
  });

  it('rejects insecure or malformed subscriptions', () => {
    expect(validatePushSubscription({ ...goodSub, endpoint: 'http://insecure.example' })).toBeNull();
    expect(validatePushSubscription({ ...goodSub, endpoint: 'javascript:alert(1)' })).toBeNull();
    expect(validatePushSubscription({ ...goodSub, keys: { p256dh: 'short', auth: 'a'.repeat(22) } })).toBeNull();
    expect(validatePushSubscription({ ...goodSub, keys: { p256dh: 'B'.repeat(90), auth: 'a' } })).toBeNull();
    expect(validatePushSubscription({ ...goodSub, keys: { p256dh: 'B'.repeat(90) + '!', auth: 'a'.repeat(22) } })).toBeNull();
    expect(validatePushSubscription(null)).toBeNull();
    expect(validatePushSubscription('nope')).toBeNull();
  });

  it('derives a stable per-endpoint id', () => {
    const id = subscriptionId(goodSub.endpoint);
    expect(id).toBe(subscriptionId(goodSub.endpoint));
    expect(id).not.toBe(subscriptionId(goodSub.endpoint + 'x'));
    expect(id).toMatch(/^[a-f0-9]{32}$/);
  });
});

describe('delivery policy', () => {
  it('classifies push failures', () => {
    expect(classifyPushFailure(404)).toBe('remove');
    expect(classifyPushFailure(410)).toBe('remove');
    expect(classifyPushFailure(429)).toBe('retry');
    expect(classifyPushFailure(503)).toBe('retry');
    expect(classifyPushFailure(0)).toBe('retry');
    expect(classifyPushFailure(400)).toBe('disable');
    expect(classifyPushFailure(401)).toBe('disable');
    expect(classifyPushFailure(403)).toBe('disable');
  });

  it('redacts contact details and clamps lock-screen text', () => {
    expect(sanitizePushText('Call 9876543210 or mail ananya@example.com', 120)).toBe('Call ·· or mail ··');
    expect(sanitizePushText('x'.repeat(300), 60)).toHaveLength(60);
    expect(sanitizePushText('Parking A-104 approved', 120)).toBe('Parking A-104 approved');
    expect(sanitizePushText('Ticket BMP-2026-000128 ready', 120)).toBe('Ticket BMP-2026-000128 ready');
  });
});

describe('push payloads', () => {
  it('builds a safe payload with an idempotency tag and same-app deep link', () => {
    const message = buildPushMessage({
      type: 'booking_approved',
      title: 'Parking request approved',
      body: 'Your request for A-104 was approved. Contact 9876543210 if this is unexpected.',
      url: '/portal/bookings',
      eventId: 'evt-123',
    });
    expect(message.tag).toBe('evt-123');
    expect(message.data).toEqual({ url: '/portal/bookings', type: 'booking_approved', eventId: 'evt-123' });
    expect(message.body).not.toContain('9876543210');
    expect(message.title.length).toBeLessThanOrEqual(60);
    expect(message.body.length).toBeLessThanOrEqual(120);
  });

  it('never deep-links outside the app', () => {
    for (const url of ['https://evil.example/page', 'javascript:alert(1)', '//evil', '/admin/settings']) {
      expect(buildPushMessage({ type: 't', title: 'T', body: 'B', url, eventId: 'e' }).data.url).toBe('/portal');
    }
    expect(buildPushMessage({ type: 't', title: 'T', body: 'B', url: '/login', eventId: 'e' }).data.url).toBe('/login');
  });

  it('truncates oversized identifiers', () => {
    const message = buildPushMessage({ type: 't'.repeat(100), title: 'T', body: 'B', eventId: 'e'.repeat(100) });
    expect(message.data.type).toHaveLength(40);
    expect(message.tag).toHaveLength(64);
    expect(message.data.eventId).toHaveLength(64);
  });
});
