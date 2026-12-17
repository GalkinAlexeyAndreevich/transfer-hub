import {
  createTransferSchema,
  type CreateTransferDto,
} from './dto/create-transfer.dto';
import {
  Body,
  Controller,
  Post,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { TransfersService } from './transfers.service';
import {
  AccessTokenGuard,
  type AuthenticatedRequest,
} from '../auth/guards/access-token.guard';
import { ApiBearerAuth, ApiHeader } from '@nestjs/swagger';
import { IdempotencyKey } from './decorators/idempotency-key.decorator';
import { TransferTimingInterceptor } from './interceptors/transfer-timing.interceptor';

@Controller('transfers')
@UseGuards(AccessTokenGuard)
@ApiBearerAuth()
export class TransfersController {
  constructor(private readonly transfersService: TransfersService) {}

  @Post()
  @UseInterceptors(TransferTimingInterceptor)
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
