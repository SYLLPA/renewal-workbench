import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AccountsModule } from './accounts/accounts.module';
import { MemoryMongoLifecycle, resolveMongoUri } from './database';

@Global()
@Module({
  providers: [MemoryMongoLifecycle],
  exports: [MemoryMongoLifecycle],
})
class DbLifecycleModule {}

@Module({
  imports: [
    DbLifecycleModule,
    MongooseModule.forRootAsync({
      imports: [DbLifecycleModule],
      inject: [MemoryMongoLifecycle],
      useFactory: async (lifecycle: MemoryMongoLifecycle) => ({ uri: await resolveMongoUri(lifecycle) }),
    }),
    AccountsModule,
  ],
})
export class AppModule {}
