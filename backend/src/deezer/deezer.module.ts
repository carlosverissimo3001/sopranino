import { Global, Module } from '@nestjs/common';
import { DeezerApiService } from './deezer-api.service';

/** Global so there is one instance, which is what makes the pause shared. */
@Global()
@Module({
  providers: [DeezerApiService],
  exports: [DeezerApiService],
})
export class DeezerModule {}
