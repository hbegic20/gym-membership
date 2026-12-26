import {
  createDeviceSchema,
  currentDeviceSchema,
  deviceListSchema,
  deviceSchema,
  errorResponseSchema,
  idSchema,
  type CreateDeviceInput,
  type CurrentDevice,
  type Device,
  type DeviceList,
} from '@gym/shared';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { DeviceToken, Roles } from '../../auth/access';
import { setDeviceCookie } from '../../auth/device-token';
import { APP_CONFIG, type AppConfig } from '../../config/config';
import { ApiZodBody, ApiZodParam, ApiZodResponse, zodPipe } from '../../validation/zod';
import { DevicesService } from './devices.service';

@ApiTags('devices')
@Controller('devices')
export class DevicesController {
  constructor(
    @Inject(DevicesService) private readonly devices: DevicesService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Roles('owner')
  @Get()
  @ApiZodResponse(200, deviceListSchema, 'Every device of the gym, active ones first')
  list(): Promise<DeviceList> {
    return this.devices.list();
  }

  @Roles('owner')
  @Post()
  @ApiZodBody(createDeviceSchema)
  @ApiZodResponse(201, deviceSchema, 'The new device; this browser gets its gym_device cookie')
  async create(
    @Body(zodPipe(createDeviceSchema)) input: CreateDeviceInput,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Device> {
    const { device, token } = await this.devices.create(input);
    setDeviceCookie(response, token, this.config.nodeEnv === 'production');
    return device;
  }

  @Roles('owner')
  @Post(':id/revoke')
  @ApiZodParam('id', idSchema)
  @HttpCode(200)
  @ApiZodResponse(200, deviceSchema, 'The revoked device; revoking twice changes nothing')
  @ApiZodResponse(404, errorResponseSchema, 'DEVICE_NOT_FOUND')
  revoke(@Param('id', zodPipe(idSchema)) id: string): Promise<Device> {
    return this.devices.revoke(id);
  }

  @DeviceToken()
  @Get('current')
  @ApiZodResponse(200, currentDeviceSchema, 'The calling device and its gym')
  @ApiZodResponse(401, errorResponseSchema, 'DEVICE_NOT_PAIRED')
  current(): Promise<CurrentDevice> {
    return this.devices.current();
  }
}
