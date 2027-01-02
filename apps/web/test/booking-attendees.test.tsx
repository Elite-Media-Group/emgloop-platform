import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { parseBookingAttendees } from '../src/booking/attendees';
import { bookingBookerName } from '../src/booking/booker-name';
import { createGoogleMeetEvent, inviteGoogleMeetAttendees } from '../src/booking/google-calendar';

test('Notetaker titles use the submitted company or the original booker name', () => {
  assert.equal(bookingBookerName({ guestCompany: '  Acme Media ', guestName: 'Jane Guest' }), 'Acme Media');
  assert.equal(bookingBookerName({ guestName: ' Jane Guest ', guestCompany: ' ' }), 'Jane Guest');
  assert.equal(bookingBookerName({ guestEmail: 'guest@example.com' }), undefined);
});

test('the booker and additional guests are each included once in the Calendar invite', async (t) => {
  const attendeeEmails = parseBookingAttendees('matt@example.com', 'charlie@example.com,\njonathan@example.com; MATT@example.com');
  assert.ok(attendeeEmails);

  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ id: 'booking1' }));
  await createGoogleMeetEvent('test-token', {
    calendarId: 'primary',
    eventId: 'booking1',
    title: 'Discovery call',
    slot: { start: 1_800_000_000_000, end: 1_800_001_800_000 },
  });

  const meeting = { hangoutLink: 'https://meet.google.com/abc-defg-hij', etag: '"booking"' };
  assert.equal(await inviteGoogleMeetAttendees('test-token', 'booking1', {}, attendeeEmails), false);
  assert.equal(await inviteGoogleMeetAttendees('test-token', 'booking1', meeting, attendeeEmails), true);
  assert.equal(fetch.mock.callCount(), 2);
  const [createUrl, createInit] = fetch.mock.calls[0]!.arguments as unknown as [string, RequestInit];
  assert.equal(new URL(createUrl).searchParams.get('sendUpdates'), 'none');
  assert.equal(JSON.parse(String(createInit.body)).conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
  const [url, init] = fetch.mock.calls[1]!.arguments as unknown as [string, RequestInit];
  assert.equal(new URL(url).searchParams.get('sendUpdates'), 'all');
  assert.equal(new Headers(init.headers).get('If-Match'), meeting.etag);
  assert.deepEqual(JSON.parse(String(init.body)).attendees, [
    { email: 'matt@example.com' },
    { email: 'charlie@example.com' },
    { email: 'jonathan@example.com' },
  ]);
  assert.equal(await inviteGoogleMeetAttendees('test-token', 'booking1', {
    ...meeting, attendees: attendeeEmails.map((email) => ({ email })),
  }, attendeeEmails), true);
  assert.equal(fetch.mock.callCount(), 2, 'retry skips attendees Google already has');
});

test('an invalid additional email is rejected instead of silently dropping an attendee', () => {
  assert.equal(parseBookingAttendees('matt@example.com', 'charlie@example.com, broken'), null);
});

test('scheduled Notetaker is disclosed in the calendar invitation without losing the introduction', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 200 }));
  const meeting = {
    hangoutLink: 'https://meet.google.com/abc-defg-hij',
    etag: '"booking"',
    description: 'Discuss a new campaign',
  };
  const attendees = ['guest@example.com'];
  assert.equal(await inviteGoogleMeetAttendees('test-token', 'booking1', meeting, attendees, true), true);
  const [, init] = fetch.mock.calls[0]!.arguments as unknown as [string, RequestInit];
  const { description } = JSON.parse(String(init.body));
  assert.match(description, /^Discuss a new campaign\n\nEMG Loop Notetaker is scheduled.*automatically record audio once admitted/);
  assert.equal(await inviteGoogleMeetAttendees('test-token', 'booking1', {
    ...meeting, description, attendees: [{ email: attendees[0] }],
  }, attendees, true), true);
  assert.equal(fetch.mock.callCount(), 1);
});

test('the public booking form acknowledges accepted bookings rather than displaying a retry error', () => {
  const guest = readFileSync(new URL('../src/app/book/_components/GuestTimeSlots.tsx', import.meta.url), 'utf8');
  const acknowledged = guest.indexOf("if (requestState === 'confirmed' || requestState === 'pending')");
  assert.ok(acknowledged >= 0 && acknowledged < guest.indexOf('<form '), 'accepted requests exit before rendering the submission form');
  assert.match(guest, /role="status"[^>]*>[\s\S]*?<h3>Thanks for booking!<\/h3>/);
  assert.doesNotMatch(guest, /still confirming your booking|Loop will retry automatically/);
  assert.match(guest, /unavailable: 'That time is no longer available/);
  assert.match(guest, /calendarUnavailable:/);
});

test('a pending booking is acknowledged only when its durable Calendar reservation can be recovered', () => {
  const confirm = readFileSync(new URL('../src/booking/confirm-request.ts', import.meta.url), 'utf8');
  assert.match(confirm, /const pending = async \(\) => \{[\s\S]*?prisma\.booking\.findFirst\(\{[\s\S]*?\.\.\.where, status: \{ in: \['REQUESTED', 'CONFIRMED'\] \}, calendarProvider: 'GOOGLE_BOOKING', calendarEventId: eventId[\s\S]*?if \(saved\?\.status === 'CONFIRMED'\) return 'confirmed' as const;[\s\S]*?return saved \? 'pending' as const : 'connect' as const;/);
});
