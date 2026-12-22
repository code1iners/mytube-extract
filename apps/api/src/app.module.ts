import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { DownloadsModule } from './downloads/downloads.module';
import { HealthModule } from './health/health.module';
import { SubtitlesModule } from './subtitles/subtitles.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      envFilePath: [`.env.${process.env.NODE_ENV}`, '.env'],
      isGlobal: true,
    }),
    ScheduleModule.forRoot(),
    DownloadsModule,
    SubtitlesModule,
    HealthModule,
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}
