import { Injectable } from '@nestjs/common';
import { TrackGroupType } from '@prisma/client';
import { PrismaService } from '@prisma/prisma.service';
import type { EventSet } from '../event.constants';

@Injectable()
export class EventSetRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The set as it is written down, and how many songs it holds already. */
  async upsert({
    slug,
    name,
    imageUrl,
    startsAt,
    endsAt,
  }: EventSet): Promise<{ id: string; trackCount: number }> {
    const fields = { name, imageUrl, startsAt, endsAt };
    const group = await this.prisma.trackGroup.upsert({
      where: { slug },
      create: { type: TrackGroupType.EVENT, slug, ...fields },
      update: fields,
      select: { id: true, _count: { select: { tracks: true } } },
    });
    return { id: group.id, trackCount: group._count.tracks };
  }
}
