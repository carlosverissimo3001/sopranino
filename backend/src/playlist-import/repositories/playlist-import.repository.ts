import { Injectable } from '@nestjs/common';
import { PlaylistSource, Prisma, TrackGroupType } from '@prisma/client';
import { PrismaService } from '@prisma/prisma.service';
import { importSlug } from '../consts';

const withImport = {
  import: true,
  _count: { select: { tracks: true } },
} satisfies Prisma.TrackGroupInclude;

export type ImportedGroup = Prisma.TrackGroupGetPayload<{
  include: typeof withImport;
}>;

export interface CreateImportDto {
  userId: string;
  source: PlaylistSource;
  externalId: string;
  name: string;
  imageUrl?: string;
  origin?: PlaylistSource;
}

@Injectable()
export class PlaylistImportRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByExternal(
    source: PlaylistSource,
    externalId: string,
  ): Promise<ImportedGroup | null> {
    return this.prisma.trackGroup.findFirst({
      where: { import: { source, externalId } },
      include: withImport,
    });
  }

  findById(trackGroupId: string): Promise<ImportedGroup | null> {
    return this.prisma.trackGroup.findFirst({
      where: { id: trackGroupId, type: TrackGroupType.IMPORTED },
      include: withImport,
    });
  }

  /** Throws P2002 when someone else created the same playlist first. */
  create(dto: CreateImportDto): Promise<ImportedGroup> {
    return this.prisma.trackGroup.create({
      data: {
        type: TrackGroupType.IMPORTED,
        name: dto.name,
        slug: importSlug(dto.source, dto.externalId),
        imageUrl: dto.imageUrl,
        import: {
          create: { source: dto.source, externalId: dto.externalId },
        },
        members: { create: { userId: dto.userId, origin: dto.origin } },
      },
      include: withImport,
    });
  }

  async addMember(
    userId: string,
    trackGroupId: string,
    origin?: PlaylistSource,
  ): Promise<void> {
    await this.prisma.trackGroupMember.upsert({
      where: { userId_trackGroupId: { userId, trackGroupId } },
      create: { userId, trackGroupId, origin },
      update: { origin },
    });
  }

  findMembership(
    userId: string,
    trackGroupId: string,
  ): Promise<{ origin: PlaylistSource | null; createdAt: Date } | null> {
    return this.prisma.trackGroupMember.findUnique({
      where: { userId_trackGroupId: { userId, trackGroupId } },
      select: { origin: true, createdAt: true },
    });
  }

  /** Newest first, by when this player added each one. */
  async listForUser(
    userId: string,
  ): Promise<
    (ImportedGroup & { addedAt: Date; origin: PlaylistSource | null })[]
  > {
    const memberships = await this.prisma.trackGroupMember.findMany({
      where: { userId, trackGroup: { type: TrackGroupType.IMPORTED } },
      orderBy: { createdAt: 'desc' },
      include: { trackGroup: { include: withImport } },
    });
    return memberships.map(({ trackGroup, createdAt, origin }) => ({
      ...trackGroup,
      addedAt: createdAt,
      origin,
    }));
  }

  /** False when the player was not a member. */
  async removeMember(userId: string, trackGroupId: string): Promise<boolean> {
    const { count } = await this.prisma.trackGroupMember.deleteMany({
      where: { userId, trackGroupId },
    });
    return count > 0;
  }

  countMembers(trackGroupId: string): Promise<number> {
    return this.prisma.trackGroupMember.count({ where: { trackGroupId } });
  }

  async delete(trackGroupId: string): Promise<void> {
    await this.prisma.trackGroup.delete({ where: { id: trackGroupId } });
  }

  async updateAfterFill(
    trackGroupId: string,
    update: { name: string; imageUrl?: string; checksum?: string },
  ): Promise<void> {
    await this.prisma.trackGroup.update({
      where: { id: trackGroupId },
      data: {
        name: update.name,
        ...(update.imageUrl && { imageUrl: update.imageUrl }),
        import: {
          update: {
            checksum: update.checksum ?? null,
            refreshedAt: new Date(),
            refreshingSince: null,
            staleSince: null,
          },
        },
      },
    });
  }

  async markRefreshing(trackGroupId: string): Promise<void> {
    await this.prisma.playlistImport.updateMany({
      where: { trackGroupId },
      data: { refreshingSince: new Date() },
    });
  }

  /** Marks the set as being read, for one caller; false for any other. */
  async claimRead(
    trackGroupId: string,
    before: { refreshedBefore: Date; startedBefore: Date },
  ): Promise<boolean> {
    const { count } = await this.prisma.playlistImport.updateMany({
      where: {
        trackGroupId,
        AND: [
          {
            OR: [
              { refreshedAt: null },
              { refreshedAt: { lt: before.refreshedBefore } },
            ],
          },
          {
            OR: [
              { refreshingSince: null },
              { refreshingSince: { lt: before.startedBefore } },
            ],
          },
        ],
      },
      data: { refreshingSince: new Date() },
    });
    return count > 0;
  }

  async markFresh(trackGroupId: string): Promise<void> {
    await this.prisma.playlistImport.update({
      where: { trackGroupId },
      data: {
        refreshedAt: new Date(),
        refreshingSince: null,
        staleSince: null,
      },
    });
  }

  async markStale(trackGroupId: string): Promise<void> {
    await this.prisma.playlistImport.updateMany({
      where: { trackGroupId, staleSince: null },
      data: {
        staleSince: new Date(),
        refreshedAt: new Date(),
        refreshingSince: null,
      },
    });
  }
}
