import { createDatabase, type Database, type DatabaseConnection } from '@gym/db';
import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config';

export const DATABASE = Symbol('DATABASE');
const DATABASE_CONNECTION = Symbol('DATABASE_CONNECTION');

@Injectable()
class DatabaseLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DATABASE_CONNECTION) private readonly connection: DatabaseConnection) {}

  async onApplicationShutdown(): Promise<void> {
    await this.connection.close();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: DATABASE_CONNECTION,
      useFactory: (config: AppConfig): DatabaseConnection =>
        createDatabase(config.databaseUrl, { maxConnections: 10 }),
      inject: [APP_CONFIG],
    },
    {
      provide: DATABASE,
      useFactory: (connection: DatabaseConnection): Database => connection.db,
      inject: [DATABASE_CONNECTION],
    },
    DatabaseLifecycle,
  ],
  exports: [DATABASE],
})
export class DatabaseModule {}
