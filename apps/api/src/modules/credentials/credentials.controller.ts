import {
  blockCredentialSchema,
  credentialListSchema,
  credentialSchema,
  errorResponseSchema,
  idSchema,
  issueCredentialSchema,
  memberQrSecretSchema,
  type BlockCredentialInput,
  type Credential,
  type CredentialList,
  type IssueCredentialInput,
  type MemberQrSecret,
} from '@gym/shared';
import { Body, Controller, Get, Header, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { MemberOnly, Roles } from '../../auth/access';
import { ApiZodBody, ApiZodParam, ApiZodResponse, zodPipe } from '../../validation/zod';
import { CredentialsService } from './credentials.service';

@ApiTags('credentials')
@Controller()
export class CredentialsController {
  constructor(@Inject(CredentialsService) private readonly credentials: CredentialsService) {}

  @Roles('owner', 'reception')
  @Get('members/:id/credentials')
  @ApiZodParam('id', idSchema)
  @ApiZodResponse(200, credentialListSchema, 'The member QR, cards and tags, active ones first')
  @ApiZodResponse(404, errorResponseSchema, 'MEMBER_NOT_FOUND')
  list(@Param('id', zodPipe(idSchema)) memberId: string): Promise<CredentialList> {
    return this.credentials.list(memberId);
  }

  @Roles('owner', 'reception')
  @Post('members/:id/credentials')
  @ApiZodParam('id', idSchema)
  @ApiZodBody(issueCredentialSchema)
  @ApiZodResponse(201, credentialSchema, 'The new card or tag')
  @ApiZodResponse(404, errorResponseSchema, 'MEMBER_NOT_FOUND')
  @ApiZodResponse(409, errorResponseSchema, 'CREDENTIAL_CODE_TAKEN or CREDENTIAL_TYPE_ACTIVE')
  issue(
    @Param('id', zodPipe(idSchema)) memberId: string,
    @Body(zodPipe(issueCredentialSchema)) input: IssueCredentialInput,
  ): Promise<Credential> {
    return this.credentials.issue(memberId, input);
  }

  @Roles('owner', 'reception')
  @Post('credentials/:id/block')
  @ApiZodParam('id', idSchema)
  @ApiZodBody(blockCredentialSchema)
  @HttpCode(200)
  @ApiZodResponse(200, credentialSchema, 'The blocked credential; blocking twice changes nothing')
  @ApiZodResponse(404, errorResponseSchema, 'CREDENTIAL_NOT_FOUND')
  block(
    @Param('id', zodPipe(idSchema)) id: string,
    @Body(zodPipe(blockCredentialSchema)) input: BlockCredentialInput,
  ): Promise<Credential> {
    return this.credentials.block(id, input);
  }

  @Roles('owner', 'reception')
  @Post('members/:id/qr/reissue')
  @ApiZodParam('id', idSchema)
  @ApiZodBody(blockCredentialSchema)
  @ApiZodResponse(201, credentialSchema, 'The new QR; the old one is blocked with the reason')
  @ApiZodResponse(404, errorResponseSchema, 'MEMBER_NOT_FOUND')
  reissueQr(
    @Param('id', zodPipe(idSchema)) memberId: string,
    @Body(zodPipe(blockCredentialSchema)) input: BlockCredentialInput,
  ): Promise<Credential> {
    return this.credentials.reissueQr(memberId, input);
  }

  @MemberOnly()
  @Get('me/qr-secret')
  @Header('Cache-Control', 'no-store')
  @ApiZodResponse(
    200,
    memberQrSecretSchema,
    'My QR secret; my first QR is created on the first call',
  )
  @ApiZodResponse(404, errorResponseSchema, 'MEMBER_NOT_FOUND')
  @ApiZodResponse(409, errorResponseSchema, 'QR_NOT_ISSUED: my QR was blocked; staff reissue it')
  qrSecret(): Promise<MemberQrSecret> {
    return this.credentials.qrSecretForMe();
  }
}
