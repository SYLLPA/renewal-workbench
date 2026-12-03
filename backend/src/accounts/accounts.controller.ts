import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { AccountsService } from './accounts.service';
import { DemoRole, Role } from './common';
import { CommentDto, CreateTaskDto, HypothesisDto, InfoRequestDto, MeetingDto, MoveItemDto, SavePlanDto, ToggleTaskDto, UpdateSignalsDto } from './dto';

/** Reads are open. Every write needs the X-Demo-Role header (cs | owner) and is checked server-side. */
@Controller()
export class AccountsController {
  constructor(private readonly svc: AccountsService) {}

  @Get('health') health() { return { ok: true }; }
  @Get('portfolio') portfolio() { return this.svc.portfolio(); }
  @Get('accounts') list() { return this.svc.listAccounts(); }
  @Get('accounts/:id') get(@Param('id') id: string) { return this.svc.getAccount(id); }

  // weekly plan
  @Post('items/:id/approve') @HttpCode(200) approve(@Param('id') id: string, @DemoRole() r: Role) { return this.svc.itemAction(id, 'approve', r); }
  @Post('items/:id/owner-only') @HttpCode(200) ownerOnly(@Param('id') id: string, @DemoRole() r: Role) { return this.svc.itemAction(id, 'owner-only', r); }
  @Post('items/:id/needs-cs') @HttpCode(200) needsCs(@Param('id') id: string, @DemoRole() r: Role) { return this.svc.itemAction(id, 'needs-cs', r); }
  @Post('items/:id/accept') @HttpCode(200) accept(@Param('id') id: string, @DemoRole() r: Role) { return this.svc.itemAction(id, 'accept', r); }
  @Post('items/:id/decline') @HttpCode(200) decline(@Param('id') id: string, @DemoRole() r: Role) { return this.svc.itemAction(id, 'decline', r); }
  @Post('items/:id/done') @HttpCode(200) done(@Param('id') id: string, @DemoRole() r: Role) { return this.svc.itemAction(id, 'done', r); }
  @Patch('items/:id/move') move(@Param('id') id: string, @Body() dto: MoveItemDto, @DemoRole() r: Role) { return this.svc.moveItem(id, dto.week, r); }

  // account detail
  @Post('accounts/:id/plan') savePlan(@Param('id') id: string, @Body() dto: SavePlanDto, @DemoRole() r: Role) { return this.svc.savePlan(id, dto, r); }
  @Post('accounts/:id/info-request') info(@Param('id') id: string, @Body() dto: InfoRequestDto, @DemoRole() r: Role) { return this.svc.saveInfoRequest(id, dto, r); }
  @Patch('accounts/:id/hypothesis') hypothesis(@Param('id') id: string, @Body() dto: HypothesisDto, @DemoRole() r: Role) { return this.svc.setHypothesis(id, dto.text, r); }
  @Patch('accounts/:id/signals') signals(@Param('id') id: string, @Body() dto: UpdateSignalsDto, @DemoRole() r: Role) { return this.svc.updateSignals(id, dto, r); }
  @Post('accounts/:id/tasks') createTask(@Param('id') id: string, @Body() dto: CreateTaskDto, @DemoRole() r: Role) { return this.svc.createTask(id, dto, r); }
  @Patch('accounts/:id/tasks/:taskId') toggleTask(@Param('id') id: string, @Param('taskId') t: string, @Body() dto: ToggleTaskDto, @DemoRole() r: Role) { return this.svc.toggleTask(id, t, dto.done, r); }
  @Post('accounts/:id/meetings') meeting(@Param('id') id: string, @Body() dto: MeetingDto, @DemoRole() r: Role) { return this.svc.createMeeting(id, dto, r); }
  @Post('accounts/:id/comments') comment(@Param('id') id: string, @Body() dto: CommentDto, @DemoRole() r: Role) { return this.svc.addComment(id, dto, r); }

  @Post('reset') @HttpCode(200) reset(@DemoRole() _r: Role) { return this.svc.reset(); }
}
