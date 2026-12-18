import {
  Controller,
  Get,
  Header,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  Req,
  Query,
} from '@nestjs/common';
import { idSchema } from '@/common/schemas/id.schema';
import { UsersService } from './users.service';
import { updateUserSchema, type UpdateUserDto } from './dto/update-user.dto';
import {
  AccessTokenGuard,
  type AuthenticatedRequest,
} from '@/modules/auth/guards/access-token.guard';
import {
  findUsersQuerySchema,
  type FindUsersQueryDto,
} from './dto/find-users.dto';
import {
  findMostActiveUsersQuerySchema,
  type FindMostActiveUsersQueryDto,
} from './dto/find-most-active-users.dto';
import { ApiBearerAuth, ApiOkResponse, ApiOperation } from '@nestjs/swagger';

@Controller('users')
@UseGuards(AccessTokenGuard)
@ApiBearerAuth()
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  findAll(@Query({ schema: findUsersQuerySchema }) query: FindUsersQueryDto) {
    return this.usersService.findAll(query);
  }

  @Get('me')
  me(@Req() request: AuthenticatedRequest) {
    return this.usersService.me(request.user.id);
  }

  @Get('me/balance')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Get the current user balance' })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['balance'],
      properties: {
        balance: { type: 'string', example: '1250.00' },
      },
    },
  })
  balance(@Req() request: AuthenticatedRequest) {
    return this.usersService.getBalance(request.user.id);
  }

  @Get('most-active')
  @ApiOperation({ summary: 'Find the most active users' })
  findMostActive(
    @Query({ schema: findMostActiveUsersQuerySchema })
    query: FindMostActiveUsersQueryDto,
  ) {
    return this.usersService.findMostActive(query);
  }

  @Get('most-active/explain')
  @ApiOperation({
    summary: 'Explain analyze the most active users query',
    description:
      'Executes the query with EXPLAIN (ANALYZE, BUFFERS) and returns its execution plan in JSON.',
  })
  explainMostActive(
    @Query({ schema: findMostActiveUsersQuerySchema })
    query: FindMostActiveUsersQueryDto,
  ) {
    return this.usersService.explainMostActive(query);
  }

  @Get(':id')
  findOne(@Param('id', { schema: idSchema }) id: number) {
    return this.usersService.findOneOrThrow(id);
  }

  @Patch(':id')
  update(
    @Param('id', { schema: idSchema }) id: number,
    @Req() request: AuthenticatedRequest,
    @Body({ schema: updateUserSchema }) dto: UpdateUserDto,
  ) {
    return this.usersService.update(id, dto, request.user.id);
  }

  @Delete(':id')
  remove(
    @Param('id', { schema: idSchema }) id: number,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.usersService.remove(id, request.user.id);
  }
}
