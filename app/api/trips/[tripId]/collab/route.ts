import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cleanText, ForbiddenError, requireOpenTrip } from '@/src/index';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { publishTripEvent } from '@/server/realtime';
import { rowToDomainTrip, type TripCollabState } from '@/server/schema';
import {
  buildTripWorkspaceDTO,
  mapAuthError,
  requireRoomActiveMember,
} from '@/server/trip-service';
import { getDestinationPhoto } from '@/components/travel-photos';

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { tripId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';

  try {
    const db = await getDb();
    const [bundle, userRooms] = await Promise.all([
      db.getTripBundle(tripId),
      db.listActiveTripsForUser(user.id),
    ]);
    if (!bundle) throw new ForbiddenError('Trip not found');

    const caller = requireRoomActiveMember(bundle, user.id);
    requireOpenTrip(rowToDomainTrip(bundle.trip));

    const currentDto = buildTripWorkspaceDTO(bundle, user.id, userRooms);
    const current: TripCollabState = currentDto.collab;
    let next: TripCollabState = {
      polls: [...current.polls],
      checklist: [...current.checklist],
      announcements: [...current.announcements],
    };

    if (action === 'create_poll') {
      const question = cleanText(body.question, 160);
      const optionA = cleanText(body.optionA, 80);
      const optionB = cleanText(body.optionB, 80);
      const catRaw = body.category;
      const category =
        catRaw === 'Restaurant' || catRaw === 'Hotel' || catRaw === 'Activity'
          ? catRaw
          : 'Activity';
      if (!question || !optionA || !optionB) {
        return NextResponse.json(
          { error: 'Question and two options are required' },
          { status: 400 },
        );
      }
      const nowIso = new Date().toISOString();
      next.polls = [
        {
          id: `poll-${randomUUID().slice(0, 8)}`,
          question,
          category,
          options: [
            {
              id: `opt-${randomUUID().slice(0, 8)}`,
              label: optionA,
              subtitle: `${category} option A`,
              imageUrl: getDestinationPhoto(optionA || bundle.trip.destination),
              voterIds: [user.id],
            },
            {
              id: `opt-${randomUUID().slice(0, 8)}`,
              label: optionB,
              subtitle: `${category} option B`,
              imageUrl: getDestinationPhoto(optionB || bundle.trip.destination),
              voterIds: [],
            },
          ],
          createdByUserId: user.id,
          createdAt: nowIso,
        },
        ...next.polls,
      ];
    } else if (action === 'vote_poll') {
      const pollId = typeof body.pollId === 'string' ? body.pollId : '';
      const optionId = typeof body.optionId === 'string' ? body.optionId : '';
      next.polls = next.polls.map((poll) => {
        if (poll.id !== pollId) return poll;
        return {
          ...poll,
          options: poll.options.map((opt) => {
            const already = opt.voterIds.includes(user.id);
            if (opt.id !== optionId) {
              return { ...opt, voterIds: opt.voterIds.filter((id) => id !== user.id) };
            }
            return {
              ...opt,
              voterIds: already
                ? opt.voterIds.filter((id) => id !== user.id)
                : [...opt.voterIds, user.id],
            };
          }),
        };
      });
    } else if (action === 'delete_poll') {
      const pollId = typeof body.pollId === 'string' ? body.pollId : '';
      next.polls = next.polls.filter((p) => p.id !== pollId);
    } else if (action === 'add_checklist') {
      const text = cleanText(body.text, 140);
      if (!text) {
        return NextResponse.json({ error: 'Checklist item text is required' }, { status: 400 });
      }
      next.checklist.push({
        id: `chk-${randomUUID().slice(0, 8)}`,
        text,
        assignee: caller.display_name,
        done: false,
      });
    } else if (action === 'toggle_checklist') {
      const itemId = typeof body.itemId === 'string' ? body.itemId : '';
      next.checklist = next.checklist.map((item) =>
        item.id === itemId ? { ...item, done: !item.done } : item,
      );
    } else if (action === 'delete_checklist') {
      const itemId = typeof body.itemId === 'string' ? body.itemId : '';
      next.checklist = next.checklist.filter((item) => item.id !== itemId);
    } else if (action === 'post_announcement') {
      const text = cleanText(body.text, 240);
      if (!text) {
        return NextResponse.json({ error: 'Announcement text is required' }, { status: 400 });
      }
      next.announcements = [
        {
          id: `ann-${randomUUID().slice(0, 8)}`,
          authorName: caller.display_name,
          text,
          createdAt: new Date().toISOString(),
        },
        ...next.announcements,
      ];
    } else if (action === 'delete_announcement') {
      const announcementId = typeof body.announcementId === 'string' ? body.announcementId : '';
      next.announcements = next.announcements.filter((a) => a.id !== announcementId);
    } else {
      return NextResponse.json({ error: 'Unknown collab action' }, { status: 400 });
    }

    await db.saveTripCollab(tripId, next);
    publishTripEvent({
      id: `evt-${randomUUID().slice(0, 8)}`,
      tripId,
      version: (bundle.trip.version ?? 1) + 1,
      kind: 'itinerary',
      actorUserId: user.id,
      actorName: caller.display_name,
      summary: `${caller.display_name} updated group polls & prep checklist`,
      createdAt: new Date().toISOString(),
    });

    bundle.collab = next;
    bundle.trip.version = (bundle.trip.version ?? 1) + 1;
    return NextResponse.json(buildTripWorkspaceDTO(bundle, user.id, userRooms));
  } catch (error) {
    const mapped = mapAuthError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
