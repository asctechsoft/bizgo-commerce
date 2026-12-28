import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppError, type JobAction } from '@bizgo/shared';
import type { AuthContext } from '../auth/auth.types';
import {
  CurrentAuth,
  Realm,
  RequestMeta,
  RequireFreshMfa,
  RequirePermissions,
} from '../auth/decorators';
import {
  AdminJobsQueryDto,
  AssignOrderDto,
  FactoryCreateDto,
  FactoryJobsQueryDto,
  FactoryUpdateDto,
  JobReasonDto,
} from './fulfillment.dto';
import { FulfillmentService } from './fulfillment.service';

type Meta = { ip: string | null; ua: string | null; requestId: string };

function requireKey(key: string | undefined): string {
  if (!key) throw new AppError('VALIDATION_ERROR', 'Thiếu header Idempotency-Key.');
  return key;
}

const IDEM = {
  name: 'Idempotency-Key',
  required: true,
  description: '16–128 chars, unique per attempt',
} as const;

const actorOf = (a: AuthContext) => ({
  userId: a.userId,
  role: a.roles.join(','),
  ipHash: a.ipHash,
});

// ───────────────────────────── back-office ─────────────────────────────

@ApiTags('Admin Fulfillment')
@ApiBearerAuth()
@Realm('ADMIN')
@Controller('v1/admin')
export class AdminFulfillmentController {
  constructor(private readonly fulfillment: FulfillmentService) {}

  @Get('factories')
  @RequirePermissions('order:assign-factory')
  @ApiOperation({ summary: 'Partner factories with their warehouse and users' })
  factories() {
    return this.fulfillment.listFactories();
  }

  @Post('factories')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Register a partner factory (tied to one warehouse). Never seeded.' })
  createFactory(
    @CurrentAuth() a: AuthContext,
    @Body() dto: FactoryCreateDto,
    @RequestMeta() m: Meta,
  ) {
    return this.fulfillment.createFactory(actorOf(a), dto, m.requestId);
  }

  @Patch('factories/:id')
  @RequirePermissions('settings:write')
  @ApiOperation({ summary: 'Rename a factory or switch it on/off (off = no new orders)' })
  updateFactory(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: FactoryUpdateDto,
    @RequestMeta() m: Meta,
  ) {
    return this.fulfillment.updateFactory(actorOf(a), id, dto, m.requestId);
  }

  @Put('factories/:id/users/:userId')
  @RequirePermissions('user:manage')
  @RequireFreshMfa(300)
  @ApiOperation({
    summary: 'Assign a factory-role account to this factory (moves it if it had another)',
  })
  assignUser(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @RequestMeta() m: Meta,
  ) {
    return this.fulfillment.assignUser(actorOf(a), id, userId, m.requestId);
  }

  @Delete('factories/:id/users/:userId')
  @RequirePermissions('user:manage')
  @RequireFreshMfa(300)
  @ApiOperation({ summary: 'Remove an account from this factory' })
  unassignUser(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @RequestMeta() m: Meta,
  ) {
    return this.fulfillment.unassignUser(actorOf(a), id, userId, m.requestId);
  }

  @Get('fulfillment/jobs')
  @RequirePermissions('order:read:all')
  @ApiOperation({ summary: 'Factory jobs across factories (back-office view)' })
  jobs(@Query() q: AdminJobsQueryDto) {
    return this.fulfillment.adminJobs(q);
  }

  @Get('orders/:id/fulfillment')
  @RequirePermissions('order:read:all')
  @ApiOperation({ summary: 'Factory jobs of one order, newest first, with their history' })
  orderJobs(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.fulfillment.adminJobsForOrder(id);
  }

  @Post('orders/:id/assign-factory')
  @HttpCode(201)
  @ApiHeader(IDEM)
  @RequirePermissions('order:assign-factory')
  @ApiOperation({
    summary:
      'Give a CONFIRMED order to a factory. The order stays CONFIRMED until the factory starts packing.',
  })
  assign(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AssignOrderDto,
    @Headers('idempotency-key') k: string | undefined,
    @RequestMeta() m: Meta,
  ) {
    return this.fulfillment
      .assignOrder(actorOf(a), id, dto.factoryId, requireKey(k), m.requestId)
      .then((r) => r.body);
  }

  @Post('fulfillment/jobs/:id/resume')
  @HttpCode(200)
  @ApiHeader(IDEM)
  @RequirePermissions('order:assign-factory')
  @ApiOperation({
    summary: 'A BLOCKED job is solved (stock arrived, customer agreed): back to the factory',
  })
  resume(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: JobReasonDto,
    @Headers('idempotency-key') k: string | undefined,
    @RequestMeta() m: Meta,
  ) {
    return this.fulfillment
      .adminAct(actorOf(a), id, 'RESUME', dto, requireKey(k), m.requestId)
      .then((r) => r.body);
  }

  @Post('fulfillment/jobs/:id/withdraw')
  @HttpCode(200)
  @ApiHeader(IDEM)
  @RequirePermissions('order:assign-factory')
  @ApiOperation({
    summary: 'Take a job back before packing started (then the order can go to another factory)',
  })
  withdraw(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: JobReasonDto,
    @Headers('idempotency-key') k: string | undefined,
    @RequestMeta() m: Meta,
  ) {
    return this.fulfillment
      .adminAct(actorOf(a), id, 'CANCEL', dto, requireKey(k), m.requestId)
      .then((r) => r.body);
  }
}

// ───────────────────────────── factory portal ─────────────────────────────

/**
 * Realm FACTORY. Every handler resolves the caller's factory from the database (never from the request)
 * and answers 404 for another factory's job. Responses are built by one allowlist mapper (ADR-0008).
 */
@ApiTags('Factory')
@ApiBearerAuth()
@Realm('FACTORY')
@Controller('v1/factory')
export class FactoryController {
  constructor(private readonly fulfillment: FulfillmentService) {}

  @Get('me')
  @RequirePermissions('fulfillment:read:asg')
  @ApiOperation({ summary: 'The factory this account works for (null until the owner assigns it)' })
  me(@CurrentAuth() a: AuthContext) {
    return this.fulfillment.factoryMe(a.userId);
  }

  @Get('jobs')
  @RequirePermissions('fulfillment:read:asg')
  @ApiOperation({ summary: "This factory's jobs (no money, no customer e-mail)" })
  list(@CurrentAuth() a: AuthContext, @Query() q: FactoryJobsQueryDto) {
    return this.fulfillment.factoryList(a, q);
  }

  @Get('jobs/:id')
  @RequirePermissions('fulfillment:read:asg')
  @ApiOperation({ summary: 'One job: items, history, and the ship label from packing on' })
  get(@CurrentAuth() a: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.fulfillment.factoryGet(a, id);
  }

  private act(
    a: AuthContext,
    id: string,
    action: JobAction,
    dto: JobReasonDto,
    key: string | undefined,
    m: Meta,
  ) {
    return this.fulfillment
      .factoryAct({ ...actorOf(a), roles: a.roles }, id, action, dto, requireKey(key), m.requestId)
      .then((r) => r.body);
  }

  @Post('jobs/:id/accept')
  @HttpCode(200)
  @ApiHeader(IDEM)
  @RequirePermissions('fulfillment:act')
  @ApiOperation({ summary: 'Accept a queued job (factory manager only)' })
  accept(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: JobReasonDto,
    @Headers('idempotency-key') k: string | undefined,
    @RequestMeta() m: Meta,
  ) {
    return this.act(a, id, 'ACCEPT', dto, k, m);
  }

  @Post('jobs/:id/reject')
  @HttpCode(200)
  @ApiHeader(IDEM)
  @RequirePermissions('fulfillment:act')
  @ApiOperation({ summary: 'Reject a queued job with a reason code (factory manager only)' })
  reject(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: JobReasonDto,
    @Headers('idempotency-key') k: string | undefined,
    @RequestMeta() m: Meta,
  ) {
    return this.act(a, id, 'REJECT', dto, k, m);
  }

  @Post('jobs/:id/stock-confirm')
  @HttpCode(200)
  @ApiHeader(IDEM)
  @RequirePermissions('fulfillment:act')
  @ApiOperation({ summary: 'Confirm the goods are held in this factory’s warehouse' })
  stockConfirm(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: JobReasonDto,
    @Headers('idempotency-key') k: string | undefined,
    @RequestMeta() m: Meta,
  ) {
    return this.act(a, id, 'CONFIRM_STOCK', dto, k, m);
  }

  @Post('jobs/:id/block')
  @HttpCode(200)
  @ApiHeader(IDEM)
  @RequirePermissions('fulfillment:act')
  @ApiOperation({ summary: 'Report a shortage or quality hold; staff then decide' })
  block(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: JobReasonDto,
    @Headers('idempotency-key') k: string | undefined,
    @RequestMeta() m: Meta,
  ) {
    return this.act(a, id, 'BLOCK', dto, k, m);
  }

  @Post('jobs/:id/start-packing')
  @HttpCode(200)
  @ApiHeader(IDEM)
  @RequirePermissions('fulfillment:act')
  @ApiOperation({ summary: 'Start packing: the order moves to PACKING' })
  startPacking(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: JobReasonDto,
    @Headers('idempotency-key') k: string | undefined,
    @RequestMeta() m: Meta,
  ) {
    return this.act(a, id, 'START_PACKING', dto, k, m);
  }

  @Post('jobs/:id/ready')
  @HttpCode(200)
  @ApiHeader(IDEM)
  @RequirePermissions('fulfillment:act')
  @ApiOperation({ summary: 'Packed and ready for hand-over: the order moves to READY_TO_SHIP' })
  ready(
    @CurrentAuth() a: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: JobReasonDto,
    @Headers('idempotency-key') k: string | undefined,
    @RequestMeta() m: Meta,
  ) {
    return this.act(a, id, 'MARK_READY', dto, k, m);
  }
}
