'use client';

import { TrackGroupCard } from '@/components/track-group/TrackGroupCard';
import { Rail } from '@/components/ui/Rail';
import { useTrackGroups } from '@/hooks/track-groups/useTrackGroups';
import { EVENT_KIND_LABEL } from '@/lib/track-group-labels';
import { TrackGroupControllerListTypeEnum as Kind } from '@/sdk';

/** Above everything else to play: it is the only row that will be gone soon. */
export function EventRail() {
  const { data: events = [] } = useTrackGroups(Kind.Event);
  if (events.length === 0) return null;

  return (
    <Rail title={EVENT_KIND_LABEL} titleLabel={EVENT_KIND_LABEL}>
      {events.map((group) => (
        <TrackGroupCard key={group.id} group={group} />
      ))}
    </Rail>
  );
}
