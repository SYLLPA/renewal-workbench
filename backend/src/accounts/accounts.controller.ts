import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { AccountsService } from './accounts.service';
import { CreateInfoRequestDto, CreatePlanDto, HypothesisDto, UpdatePlanDto, UpdateSignalsDto } from './dto';

@Controller()
export class AccountsController {
  constructor(private readonly svc: AccountsService) {}

  @Get('health') health() { return { ok: true }; }
  @Get('meta') meta() { return this.svc.meta_(); }
  @Get('portfolio') portfolio() { return this.svc.portfolio(); }
  @Get('accounts') list() { return this.svc.listAccounts(); }
  @Get('accounts/:id') get(@Param('id') id: string) { return this.svc.getAccount(id); }

  @Post('accounts/:id/plans') createPlan(@Param('id') id: string, @Body() dto: CreatePlanDto) { return this.svc.createPlan(id, dto); }
  @Post('accounts/:id/info-requests') createInfo(@Param('id') id: string, @Body() dto: CreateInfoRequestDto) { return this.svc.createInfoRequest(id, dto); }
  @Patch('accounts/:id/plans/:planId') updatePlan(@Param('id') id: string, @Param('planId') planId: string, @Body() dto: UpdatePlanDto) { return this.svc.updatePlan(id, planId, dto); }
  @Patch('accounts/:id/hypothesis') hypothesis(@Param('id') id: string, @Body() dto: HypothesisDto) { return this.svc.setHypothesis(id, dto.text); }
  @Patch('accounts/:id/signals') signals(@Param('id') id: string, @Body() dto: UpdateSignalsDto) { return this.svc.updateSignals(id, dto); }

  @Post('reset') @HttpCode(200) reset() { return this.svc.reset(); }
}
