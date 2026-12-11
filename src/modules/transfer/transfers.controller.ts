import {
  createTransferSchema,
  type CreateTransferDto,
} from './dto/create-transfer.dto';
import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { TransfersService } from './transfers.service';
import {
  AccessTokenGuard,
  type AuthenticatedRequest,
} from '../auth/guards/access-token.guard';
import { ApiBearerAuth, ApiHeader } from '@nestjs/swagger';
import { z } from 'zod';

const idempotencyKeySchema = z.uuid();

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
    @Body({ schema: createTransferSchema }) dto: CreateTransferDto,
    @Headers('idempotency-key') header: unknown,
  ) {
    const key = idempotencyKeySchema.safeParse(header);
    if (!key.success) {
      throw new BadRequestException('Idempotency-Key: ожидается UUID');
    }

    const { toUserId, amount } = dto;
    return this.transfersService.transfer(
      request.user.id,
      toUserId,
      amount,
      key.data,
    );
  }
}
