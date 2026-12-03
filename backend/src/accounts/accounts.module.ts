import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AccountSchema, MetaSchema } from './account.schema';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: 'Account', schema: AccountSchema, collection: 'accounts' }, { name: 'Meta', schema: MetaSchema, collection: 'meta' }])],
  controllers: [AccountsController],
  providers: [AccountsService],
})
export class AccountsModule {}
