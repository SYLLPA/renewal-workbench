import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AccountSchema, ItemSchema, MetaSchema } from './account.schema';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';
import { LockService } from './common';
import { ItemsService } from './items.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: 'Account', schema: AccountSchema, collection: 'accounts' },
      { name: 'Item', schema: ItemSchema, collection: 'planitems' },
      { name: 'Meta', schema: MetaSchema, collection: 'meta' },
    ]),
  ],
  controllers: [AccountsController],
  providers: [AccountsService, ItemsService, LockService],
})
export class AccountsModule {}
