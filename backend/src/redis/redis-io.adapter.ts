import { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Duplex } from 'stream';
import type { ServerOptions } from 'socket.io';
import { RedisService } from './redis.service';

/** How long a websocket gets to say goodbye when the server is closing. */
const SOCKET_CLOSE_GRACE_MS = 1_000;

/**
 * Without this, `.to(room).emit()` only reaches sockets held by the emitting
 * process, so two players in one room see nothing of each other whenever more
 * than one instance is up — including the overlap of every rolling deploy.
 */
export class RedisIoAdapter extends IoAdapter {
  private adapterConstructor: ReturnType<typeof createAdapter>;
  private readonly websockets = new Set<Duplex>();

  constructor(private readonly app: INestApplicationContext) {
    super(app);
  }

  async connect(): Promise<void> {
    const redis = this.app.get(RedisService);

    // Pub/sub puts a connection into subscriber mode, where it can run nothing
    // else — hence two duplicates rather than the shared client.
    const pubClient = redis.duplicate();
    const subClient = redis.duplicate();

    await Promise.all([pubClient.ping(), subClient.ping()]);

    this.adapterConstructor = createAdapter(pubClient, subClient);
  }

  createIOServer(port: number, options?: ServerOptions): unknown {
    const server = super.createIOServer(port, options) as {
      adapter: (a: unknown) => void;
    };
    server.adapter(this.adapterConstructor);
    this.httpServer.on('upgrade', (_req: unknown, socket: Duplex) => {
      this.websockets.add(socket);
      socket.once('close', () => this.websockets.delete(socket));
    });
    return server;
  }

  /**
   * A phone that has dropped off the network never answers the close frame, and
   * `ws` waits 30 seconds for it, holding the whole shutdown up.
   */
  override async close(
    server: Parameters<IoAdapter['close']>[0],
  ): Promise<void> {
    const cutOff = setTimeout(() => {
      for (const socket of this.websockets) {
        socket.destroy();
      }
    }, SOCKET_CLOSE_GRACE_MS);
    await super.close(server);
    clearTimeout(cutOff);
  }
}
