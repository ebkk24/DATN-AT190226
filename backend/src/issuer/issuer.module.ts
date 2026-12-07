import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IssuedCertificate } from '../issuance/issuance.entity';
import { RevocationBatch } from '../revocation/revocation-batch.entity';
import { IssuerController } from './issuer.controller';
import { IssuerService } from './issuer.service';
import { RevocationModule } from '../revocation/revocation.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([IssuedCertificate, RevocationBatch]),
    RevocationModule,
  ],
  controllers: [IssuerController],
  providers: [IssuerService],
  exports: [IssuerService],
})
export class IssuerModule {}
