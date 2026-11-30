import {
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from "class-validator";

/**
 * El lead se identifica por cliente (la oportunidad abierta se resuelve) o por
 * oportunidad. Ambos campos son opcionales en el DTO y se validan entre sí para
 * poder responder `DATOS_INCOMPLETOS` con un código claro.
 */
export class AsignarLeadDto {
  @IsOptional()
  @IsString()
  clienteId?: string;

  @IsOptional()
  @IsString()
  oportunidadId?: string;

  @IsString()
  @MinLength(1)
  asesorId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(280)
  motivo?: string;
}

export class SoltarLeadDto {
  @IsOptional()
  @IsString()
  clienteId?: string;

  @IsOptional()
  @IsString()
  oportunidadId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(280)
  motivo?: string;
}

export class CandidatosQueryDto {
  @IsOptional()
  @IsString()
  clienteId?: string;

  @ValidateIf((dto: CandidatosQueryDto) => !dto.clienteId)
  @IsOptional()
  @IsString()
  oportunidadId?: string;
}
