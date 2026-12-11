import {
  createTransferSchema,
  type CreateTransferDto,
} from './dto/create-transfer.dto';
import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { TransfersService } from './transfers.service';
import {
  AccessTokenGuard,
  type AuthenticatedRequest,
} from '../auth/guards/access-token.guard';
import { ApiBearerAuth, ApiHeader } from '@nestjs/swagger';
import { IdempotencyKey } from './decorators/idempotency-key.decorator';

@Controller('transfers')
@UseGuards(AccessTokenGuard)
@ApiBearerAuth()
export class TransfersController {
  constructor(private readonly transfersService: TransfersService) {}

  @Post()
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  })
  transfer(
    @Req() request: AuthenticatedRequest,
    @IdempotencyKey() idempotencyKey: string,
    @Body({ schema: createTransferSchema }) dto: CreateTransferDto,
  ) {
    const { toUserId, amount } = dto;
    return this.transfersService.transfer(
      request.user.id,
      toUserId,
      amount,
      idempotencyKey,
    );
  }
}
