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
import { ApiBearerAuth } from '@nestjs/swagger';

@Controller('transfers')
@UseGuards(AccessTokenGuard)
@ApiBearerAuth()
export class TransfersController {
  constructor(private readonly transfersService: TransfersService) {}

  @Post()
  transfer(
    @Req() request: AuthenticatedRequest,
    @Body({ schema: createTransferSchema }) dto: CreateTransferDto,
  ) {
    const { toUserId, amount } = dto;
    return this.transfersService.transfer(request.user.id, toUserId, amount);
  }
}
