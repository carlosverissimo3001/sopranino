import { JobsOptions } from 'bullmq';

export const SESSION_COOKIE_NAME = 'unpaused_session';

/** Outlives the session so an anonymous player keeps their row and streak. */
export const DEVICE_COOKIE_NAME = 'unpaused_device';
export const DEVICE_TOKEN_TTL = 365 * 24 * 60 * 60; // 1 year in seconds
export const DEVICE_TOKEN_PREFIX = 'device:';

/** Ties an OAuth callback to the browser that started the flow. */
export const OAUTH_STATE_COOKIE_NAME = 'unpaused_oauth_state';
export const OAUTH_STATE_TTL = 600; // 10 minutes, matching the PKCE state
export const TRACK_PREVIEW_CACHE_TTL = 86400; // 24 hours in seconds
export const TRACK_PREVIEW_CACHE_PREFIX = 'track_preview:';
export const LIKED_SONGS_ID_SUFFIX = '-liked-songs';

/** The most streak freezes a player can hold at once. */
export const MAX_FREEZES = 5;

// Playlist & Spotify caching
export const PLAYLIST_CACHE_PREFIX = 'playlists:';
export const PLAYLIST_META_CACHE_PREFIX = 'playlist_meta:';
export const LIKED_META_CACHE_PREFIX = 'liked_meta:';
export const PLAYLIST_TRACKS_CACHE_PREFIX = 'playlist_tracks:';
export const LIKED_TRACKS_CACHE_PREFIX = 'liked_tracks:';
export const PLAYLIST_TOTAL_TRACKS_PREFIX = 'playlist_total:';
export const PLAYLIST_CACHE_TTL = 5 * 60 * 60; // 5 hours
export const TRACK_BATCH_CACHE_TTL = 5 * 60 * 60;

// Job Constants
export const AGE_TO_KEEP_JOBS = 3 * 24 * 60 * 60; // 3 days in seconds
export const MAX_JOB_HISTORY = 500; // Max number of completed/failed jobs to keep in Redis

// Queues
export const GAME_CLEANUP_QUEUE = 'game-cleanup';
export const CHART_REFRESH_QUEUE = 'chart-refresh';
export const EVENT_SETS_QUEUE = 'event-sets';
export const DAILY_TRACK_QUEUE = 'daily-track';
export const ROOM_CLEANUP_QUEUE = 'room-cleanup';
export const PLAYLIST_IMPORT_QUEUE = 'playlist-import';
export const GAUNTLET_CLEANUP_QUEUE = 'gauntlet-cleanup';

// Jobs
export const CLEAN_UP_ABANDONED_GAMES_JOB = 'abandoned-games-task';
export const REFRESH_CHARTS_JOB = 'refresh-charts';
export const FILL_EVENT_SETS_JOB = 'fill-event-sets';
export const FILL_DAILY_TRACK_JOB = 'fill-daily-track';
export const EXPIRE_ABANDONED_ROOMS_JOB = 'expire-abandoned-rooms';
export const CLOSE_ROOM_FINISH_WINDOW_JOB = 'close-room-finish-window';
export const FILL_PLAYLIST_IMPORT_JOB = 'fill-playlist-import';
export const END_ABANDONED_RUNS_JOB = 'end-abandoned-runs';
export const JOB_OPTIONS_WITH_BACKOFF: JobsOptions = {
  attempts: 3,
  backoff: {
    type: 'exponential',
    delay: 5000,
  },
  removeOnComplete: {
    age: AGE_TO_KEEP_JOBS,
    count: MAX_JOB_HISTORY,
  },
};

export type JobDataMap = {
  [CLEAN_UP_ABANDONED_GAMES_JOB]: Record<string, never>;
  [REFRESH_CHARTS_JOB]: Record<string, never>;
  [FILL_EVENT_SETS_JOB]: Record<string, never>;
  [FILL_DAILY_TRACK_JOB]: Record<string, never>;
  [EXPIRE_ABANDONED_ROOMS_JOB]: Record<string, never>;
  [CLOSE_ROOM_FINISH_WINDOW_JOB]: { roomId: string };
  [FILL_PLAYLIST_IMPORT_JOB]: { trackGroupId: string };
  [END_ABANDONED_RUNS_JOB]: Record<string, never>;
};

export type JobNames = keyof JobDataMap;

export const GAME_MAX_ROUNDS = 6;

/** The track pool only changes when it is reseeded, so this can be long. */
export const POOL_CANDIDATE_CACHE_MS = 10 * 60 * 1000;

/** Fewer playable songs than this and an artist set repeats itself too soon to list. */
export const ARTIST_SET_MIN_TRACKS = 40;

/** Selection weight multiplies by this for every decade after the pivot. */
export const RECENCY_PER_DECADE = 1.8;
export const RECENCY_PIVOT_YEAR = 2005;

// Track pool — what a player without a Spotify library plays from.
export const POOL_PLAYLIST_ID = 'pool';

/** Unreachable with an app token: every playlist 401s. Replaced in CAR-177. */
export const POOL_PLAYLIST_IDS: string[] = [
  '37i9dQZEVXbKyJS56d1pgi',
  '37i9dQZEVXbNFJfN1Vw8d9',
  '37i9dQZEVXbLnolsZ8PSNw',
  '37i9dQZEVXbLRQDuF5jeBp',
  '37i9dQZEVXbMDoHDwVN2tF',
];

export const POOL_PLAYLIST_TRACKS_CACHE_PREFIX = 'pool:playlist_tracks:';
export const POOL_PLAYLIST_TRACKS_CACHE_TTL = 6 * 60 * 60;

export const POOL_MAX_PREVIEW_ATTEMPTS = 10;
/** A first game draws from this share of a pool or group, most famous first. */

// Multiplayer room state (Redis-backed so it survives a restart and is shared across instances)
export const ROOM_PRESENCE_PREFIX = 'room:presence:';
/** Sorted set of roomId -> host-disconnect deadline, so the sweep is a range query and ZREM is the atomic claim. */
export const ROOM_HOST_GONE_KEY = 'room:host-gone';

/**
 * Set once the room has been told its host is gone. Without it a host who comes
 * back after the grace lapses is never announced, and the room stays stuck on
 * "host disconnected" with no way to recover.
 */
export const ROOM_HOST_ANNOUNCED_PREFIX = 'room:host-announced:';
export const ROOM_HOST_ANNOUNCED_TTL = 60 * 60;

/**
 * A member is online while their last heartbeat is inside this window. It must
 * comfortably exceed ROOM_HEARTBEAT_MS or a slow round-trip reads as a leave.
 */
export const ROOM_PRESENCE_STALE_MS = 45 * 1000;
export const ROOM_HEARTBEAT_MS = 15 * 1000;

/** Outlives the staleness window so a dead instance's members lapse, not linger. */
export const ROOM_PRESENCE_TTL = 5 * 60;

/** Grace for a page refresh before the room is told its host is gone. */
export const ROOM_HOST_GONE_GRACE_MS = 5 * 1000;

/**
 * Sorted set of "roomId:userId" -> when the seat is forfeit. Closing a tab and
 * refreshing look identical to the server, so a seat is only given up after
 * long enough that it cannot have been a refresh.
 */
export const ROOM_PLAYER_GONE_KEY = 'room:player-gone';
export const ROOM_PLAYER_GONE_GRACE_MS = 20 * 1000;
export const ROOM_SWEEP_INTERVAL_MS = 2 * 1000;

/**
 * How many findable rooms the lobby considers. Presence is checked per room,
 * so this bounds the Redis round trips as much as the list length.
 */
export const LOBBY_MAX_ROOMS = 30;

/** Socket room every lobby browser sits in. */
export const LOBBY_ROOM = 'lobby';

/**
 * How long a lobby change waits for its neighbours. A room filling fires
 * several events in a second, and watchers want one update, not four.
 */
export const LOBBY_BROADCAST_DEBOUNCE_MS = 300;

export const ROOM_MIN_PLAYERS = 2;
export const ROOM_DEFAULT_PLAYERS = 20;
export const ROOM_SIZE_OPTIONS = [5, 10, 20, 50] as const;

/** A room name reaches the public lobby, so it is capped like any public string. */
export const ROOM_NAME_MAX_LENGTH = 40;

/**
 * A room nobody is in is only abandoned once it cannot plausibly come back. A
 * lobby left open goes sooner than a game in progress, where players might be
 * mid-round with the tab in the background.
 */
export const ROOM_WAITING_ABANDONED_AFTER_MS = 15 * 60 * 1000;
export const ROOM_PLAYING_ABANDONED_AFTER_MS = 6 * 60 * 60 * 1000;

/** Every half hour. Rooms are cheap to leave behind and cheap to sweep. */
export const ROOM_CLEANUP_CRON = '*/30 * * * *';

/**
 * Once the host has played the room out, how long everyone else keeps, per
 * round the room was set to. A longer room is a longer way behind, and ten
 * seconds a round is still short enough that a stream never waits on somebody
 * who walked away.
 */
export const ROOM_FINISH_WINDOW_PER_ROUND_MS = 10 * 1000;

/** However long the room is, nobody waits past this. */
export const ROOM_FINISH_WINDOW_MAX_MS = 90 * 1000;

/**
 * Claimed by the first correct answer in a round, so twenty simultaneous
 * finishes still announce one winner. Outlives any single game.
 */
export const ROOM_FIRST_SOLVE_PREFIX = 'room:first-solve:';
export const ROOM_FIRST_SOLVE_TTL = 6 * 60 * 60;

/** Standings are room-wide, so a burst of finishes is one broadcast. */
export const SCOREBOARD_BROADCAST_DEBOUNCE_MS = 300;

// Chat. Redis only: nothing a player types is written to Postgres.
export const CHAT_PREFIX = 'room:chat:';

/** Enough for somebody joining mid-game to read the room, not a transcript. */
export const CHAT_HISTORY_SIZE = 30;

/**
 * Outlives a long game but not the day. A room that ends takes its chat with
 * it; this is only the ceiling for one nobody closed.
 */
export const CHAT_TTL = 6 * 60 * 60;

/** Past this a message is a paragraph, and the panel is not a document. */
export const CHAT_MAX_LENGTH = 300;

/**
 * Flooding is not what a classifier stops, so the socket counts for itself. Per
 * socket rather than per user: a second tab is a second seat in the same room.
 */
export const CHAT_BURST = 5;
export const CHAT_BURST_WINDOW_MS = 10_000;

/**
 * Blocked messages before somebody loses chat for the rest of the room. Three
 * rather than five: a block means the model was fairly sure, and every one of
 * them leaves a mark the whole room can see. Warned on the second, so the
 * last one is never a surprise. Playing is unaffected.
 */
export const CHAT_STRIKES = 3;
export const CHAT_STRIKE_PREFIX = 'room:chat-strikes:';

export const TRACK_ARTISTS_PREFIX = 'track:artists:';
export const TRACK_ARTISTS_TTL = 30 * 24 * 60 * 60;
export const TRACK_ARTISTS_TIMEOUT_MS = 1500;

/**
 * How long Postgres and Redis each get to answer a health check. Well under the
 * timeout of any monitor asking, so a hung one is reported rather than guessed.
 */
export const HEALTH_TIMEOUT_MS = 2_000;

/**
 * The longest a stopping instance may take to finish what it is doing. The
 * host has to wait at least this long before it kills the process.
 */
export const SHUTDOWN_DEADLINE_MS = 20_000;
