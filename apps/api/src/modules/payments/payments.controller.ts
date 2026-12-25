import {
  errorResponseSchema,
  idSchema,
  paymentListQuerySchema,
  paymentListSchema,
  recordedPaymentSchema,
  recordPaymentSchema,
  stornoPaymentSchema,
  type PaymentList,
  type PaymentListQuery,
  type RecordedPayment,
  type RecordPaymentInput,
  type StornoPaymentInput,
} from '@gym/shared';
import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Roles } from '../../auth/access';
import {
  ApiZodBody,
  ApiZodParam,
  ApiZodQuery,
  ApiZodResponse,
  zodPipe,
} from '../../validation/zod';
import { PaymentsService } from './payments.service';

const listQuery = paymentListQuerySchema.shape;

@ApiTags('payments')
@Controller('payments')
export class PaymentsController {
  constructor(@Inject(PaymentsService) private readonly payments: PaymentsService) {}

  @Roles('owner', 'reception')
  @Get()
  @ApiZodQuery('date', listQuery.date)
  @ApiZodQuery('memberId', listQuery.memberId)
  @ApiZodQuery('cursor', listQuery.cursor)
  @ApiZodQuery('limit', listQuery.limit)
  @ApiZodResponse(200, paymentListSchema, 'Payments and stornos, newest first')
  @ApiZodResponse(400, errorResponseSchema, 'VALIDATION_FAILED, also for a malformed cursor')
  list(@Query(zodPipe(paymentListQuerySchema)) query: PaymentListQuery): Promise<PaymentList> {
    return this.payments.list(query);
  }

  @Roles('owner', 'reception')
  @Post()
  @ApiZodBody(recordPaymentSchema)
  @ApiZodResponse(
    201,
    recordedPaymentSchema,
    'The payment, its membership period and the member; a retry with the same key answers the first result',
  )
  @ApiZodResponse(404, errorResponseSchema, 'MEMBER_NOT_FOUND or PLAN_NOT_FOUND')
  @ApiZodResponse(
    409,
    errorResponseSchema,
    'PAYMENT_AMOUNT_MISMATCH (details.priceFeninga), PLAN_ARCHIVED or IDEMPOTENCY_KEY_REUSED',
  )
  record(@Body(zodPipe(recordPaymentSchema)) input: RecordPaymentInput): Promise<RecordedPayment> {
    return this.payments.record(input);
  }

  @Roles('owner', 'reception')
  @Post(':id/storno')
  @ApiZodParam('id', idSchema)
  @ApiZodBody(stornoPaymentSchema)
  @ApiZodResponse(201, recordedPaymentSchema, 'The storno, the cancelled period and the member')
  @ApiZodResponse(
    403,
    errorResponseSchema,
    'STORNO_NOT_ALLOWED: reception may storno only their own payments of today',
  )
  @ApiZodResponse(404, errorResponseSchema, 'PAYMENT_NOT_FOUND')
  @ApiZodResponse(
    409,
    errorResponseSchema,
    'PAYMENT_ALREADY_STORNOED, STORNO_NOT_LATEST or IDEMPOTENCY_KEY_REUSED',
  )
  @ApiZodResponse(422, errorResponseSchema, 'INVALID_STORNO: a storno cannot be stornoed')
  storno(
    @Param('id', zodPipe(idSchema)) id: string,
    @Body(zodPipe(stornoPaymentSchema)) input: StornoPaymentInput,
  ): Promise<RecordedPayment> {
    return this.payments.storno(id, input);
  }
}
